import * as cron from 'node-cron';
import * as fs from 'fs';
import * as path from 'path';
import { parseExpression } from 'cron-parser';
import type { EdvalToCanvasConfig } from '@mattkrins/edval-canvas-contracts';

// ── Types ─────────────────────────────────────────────────────────────────────

interface SyncStateFile {
    lastSyncAt: number;
    mtimes: {
        ST_8827: number;
        SF_8827: number;
        edvalJson: number;
    };
}

interface ScheduleLogger {
    info: (msg: string) => void;
    warn: (msg: string) => void;
    error: (msg: string) => void;
}

// ── Module state ──────────────────────────────────────────────────────────────

let activeCronJob: cron.ScheduledTask | null = null;

const SYNC_STATE_FILENAME = '.sync-state.json';

interface ScheduleEventLog {
  lastTickAt: number | null;
  lastSkipReason: string | null;
  lastSkipAt: number | null;
  lastErrorAt: number | null;
  lastErrorMessage: string | null;
}

const eventLog: ScheduleEventLog = {
  lastTickAt: null,
  lastSkipReason: null,
  lastSkipAt: null,
  lastErrorAt: null,
  lastErrorMessage: null,
};

// ── Internal helpers ──────────────────────────────────────────────────────────

function getSyncStatePath(config: EdvalToCanvasConfig): string {
    return path.join(config.paths.staging, SYNC_STATE_FILENAME);
}

export function readSyncState(stagingDir: string): SyncStateFile | null {
    const statePath = path.join(stagingDir, SYNC_STATE_FILENAME);
    try {
        if (!fs.existsSync(statePath)) return null;
        return JSON.parse(fs.readFileSync(statePath, 'utf8')) as SyncStateFile;
    } catch {
        return null;
    }
}

export function getFileMtime(filePath: string): number {
    try {
        return fs.statSync(filePath).mtimeMs;
    } catch {
        return 0;
    }
}

function shouldSkip(config: EdvalToCanvasConfig, logger: ScheduleLogger): boolean {
    // If skipUnchanged is explicitly disabled, always run
    if (config.schedule?.skipUnchanged === false) return false;

    const state = readSyncState(config.paths.staging);
    // No prior state file means we've never synced — run
    if (!state) return false;

    const sources: Array<keyof SyncStateFile['mtimes']> = ['ST_8827', 'SF_8827', 'edvalJson'];
    for (const key of sources) {
        const currentMtime = getFileMtime(config.paths[key]);
        if (currentMtime > state.mtimes[key]) {
            logger.info(`[scheduled] Source file changed: ${key}`);
            return false;
        }
    }

    return true;
}

// ── Exports ───────────────────────────────────────────────────────────────────

/**
 * Write the current source file mtimes to `.sync-state.json` in the staging
 * directory. Call this after a successful sync to enable the skip-unchanged guard.
 */
export function writeSyncState(config: EdvalToCanvasConfig): void {
    const statePath = getSyncStatePath(config);
    const state: SyncStateFile = {
        lastSyncAt: Date.now(),
        mtimes: {
            ST_8827: getFileMtime(config.paths.ST_8827),
            SF_8827: getFileMtime(config.paths.SF_8827),
            edvalJson: getFileMtime(config.paths.edvalJson),
        },
    };
    try {
        fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
    } catch {
        // Non-fatal — worst case next scheduled run will just proceed unconditionally
    }
}

/**
 * Stop and clear the active cron job, if any.
 */
export function stopScheduler(): void {
    if (activeCronJob) {
        activeCronJob.stop();
        activeCronJob = null;
    }
}

/**
 * Returns the next scheduled run timestamp and last sync timestamp for the
 * given config. Safe to call at any time — returns nulls when unavailable.
 */
export function getScheduleInfo(config: EdvalToCanvasConfig): {
    nextRunAt: number | null;
    lastScheduledSyncAt: number | null;
} {
    let nextRunAt: number | null = null;
    const expr = config.schedule?.cron;
    if (expr) {
        try {
            const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
            const interval = parseExpression(expr, { tz: timezone });
            nextRunAt = interval.next().getTime();
        } catch {
            nextRunAt = null;
        }
    }

    const state = readSyncState(config.paths.staging);
    return { nextRunAt, lastScheduledSyncAt: state?.lastSyncAt ?? null };
}

/**
 * Returns the schedule event log (cron ticks, skips, errors).
 */
export function getScheduleEventLog(): ScheduleEventLog {
    return eventLog;
}

/**
 * Start the scheduler using the cron expression in `config.schedule.cron`.
 * Stops any previously registered job first. Safe to call on every config reload.
 *
 * @param config    Current loaded config
 * @param onTrigger Async callback to invoke when the cron fires (should not throw)
 * @param logger    Logger instance (fastify.log compatible)
 */
export function startScheduler(
    config: EdvalToCanvasConfig,
    onTrigger: () => Promise<unknown>,
    logger: ScheduleLogger,
): void {
    stopScheduler();

    const expr = config.schedule?.cron;
    if (!expr) {
        logger.info('[scheduler] No cron expression configured — scheduler inactive');
        return;
    }

    if (!cron.validate(expr)) {
        logger.error(`[scheduler] Invalid cron expression: "${expr}" — scheduler not started`);
        return;
    }

    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

    activeCronJob = cron.schedule(expr, () => {
        eventLog.lastTickAt = Date.now();
        logger.info('[scheduled] Cron trigger fired');

        if (shouldSkip(config, logger)) {
            const reason = 'source files unchanged since last run';
            eventLog.lastSkipReason = reason;
            eventLog.lastSkipAt = Date.now();
            logger.info(`[scheduled] Skipping sync — ${reason}`);
            return;
        }

        logger.info('[scheduled] Starting scheduled sync');
        onTrigger().catch((err: unknown) => {
            const message = err instanceof Error ? err.message : String(err);
            eventLog.lastErrorAt = Date.now();
            eventLog.lastErrorMessage = message;
            logger.error(`[scheduled] Sync failed: ${message}`);
        });
    }, { timezone });

    logger.info(`[scheduler] Cron job registered: "${expr}" (timezone: ${timezone})`);
}
