import * as path from 'path';
import type { EdvalToCanvasConfig } from '@mattkrins/edval-canvas-contracts';
import { readSyncState, getFileMtime } from './schedule';

// ── Constants ─────────────────────────────────────────────────────────────────

/** How often to poll input file mtimes. */
const POLL_INTERVAL_MS = 30_000;

/** Mtimes must be unchanged for this long (ms) before triggering a sync.
 * Handles large files that take several minutes to finish copying. */
const STABILITY_WINDOW_MS = 120_000;

/** Minimum gap between watcher-triggered syncs. */
const COOLDOWN_MS = 300_000;

// ── Types ─────────────────────────────────────────────────────────────────────

type InputFileKey = 'ST_8827' | 'SF_8827' | 'edvalJson';
type Mtimes = Record<InputFileKey, number>;

const INPUT_FILE_KEYS: InputFileKey[] = ['ST_8827', 'SF_8827', 'edvalJson'];

interface WatcherEventLog {
    active: boolean;
    lastDetectAt: number | null;
    lastTriggerAt: number | null;
    lastSkipAt: number | null;
    lastSkipReason: string | null;
    lastErrorAt: number | null;
    lastErrorMessage: string | null;
}

interface WatcherLogger {
    info: (msg: string) => void;
    warn: (msg: string) => void;
    error: (msg: string) => void;
}

// ── Module state ──────────────────────────────────────────────────────────────

let activePoller: NodeJS.Timeout | null = null;

/** The mtime snapshot from when the last sync completed (or server start). */
let baselineMtimes: Mtimes = { ST_8827: 0, SF_8827: 0, edvalJson: 0 };

/** The mtime snapshot from the most recent poll tick. */
let lastSeenMtimes: Mtimes = { ST_8827: 0, SF_8827: 0, edvalJson: 0 };

/** Timestamp of the last tick where lastSeenMtimes changed vs the previous tick. */
let lastChangeAt: number | null = null;

/** Timestamp of the last sync this watcher triggered. */
let lastTriggerAt = 0;

const eventLog: WatcherEventLog = {
    active: false,
    lastDetectAt: null,
    lastTriggerAt: null,
    lastSkipAt: null,
    lastSkipReason: null,
    lastErrorAt: null,
    lastErrorMessage: null,
};

// ── Internal helpers ──────────────────────────────────────────────────────────

function mtimesEqual(a: Mtimes, b: Mtimes): boolean {
    return INPUT_FILE_KEYS.every((k) => a[k] === b[k]);
}

/**
 * Reads the current mtime for each input file.
 * Per-file try/catch: a missing or inaccessible file returns 0 and never throws.
 */
function readCurrentMtimes(config: EdvalToCanvasConfig): Mtimes {
    const result: Mtimes = { ST_8827: 0, SF_8827: 0, edvalJson: 0 };
    for (const key of INPUT_FILE_KEYS) {
        try {
            result[key] = getFileMtime(config.paths[key]);
        } catch {
            result[key] = 0;
        }
    }
    return result;
}

/**
 * Seeds baselineMtimes from .sync-state.json if it exists, otherwise from
 * the current file mtimes. This prevents a spurious trigger on server start
 * when files haven't changed since the last successful sync.
 */
function seedBaseline(config: EdvalToCanvasConfig): Mtimes {
    try {
        const state = readSyncState(config.paths.staging);
        if (state) {
            return {
                ST_8827: state.mtimes.ST_8827,
                SF_8827: state.mtimes.SF_8827,
                edvalJson: state.mtimes.edvalJson,
            };
        }
    } catch {
        // Non-fatal; fall through to reading current mtimes
    }
    return readCurrentMtimes(config);
}

// ── Exports ───────────────────────────────────────────────────────────────────

/**
 * Returns a snapshot of the watcher event log. Safe to call at any time.
 */
export function getWatcherEventLog(): WatcherEventLog {
    return { ...eventLog };
}

/**
 * Stops and clears the active poller, if any. Resets the active flag.
 * Safe to call when no watcher is running.
 */
export function stopWatcher(): void {
    if (activePoller !== null) {
        clearInterval(activePoller);
        activePoller = null;
    }
    eventLog.active = false;
}

/**
 * Starts polling input files for changes. Stops any previous watcher first
 * (safe to call on config reload). No-ops if watchInputFiles is not enabled.
 *
 * @param config     Current loaded config.
 * @param onTrigger  Async callback invoked when a settled change is detected.
 *                   May reject — the rejection is caught here and recorded in
 *                   the event log.
 * @param isBusy     Predicate returning true if a sync is already in progress.
 *                   Consulted right before triggering. When busy, the watcher
 *                   skips this cycle but does NOT advance its baseline, so the
 *                   change will be retried on the next poll.
 * @param logger     Logger instance (fastify.log compatible).
 */
export function startWatcher(
    config: EdvalToCanvasConfig,
    onTrigger: () => Promise<unknown>,
    isBusy: () => boolean,
    logger: WatcherLogger,
): void {
    stopWatcher();

    if (config.schedule?.watchInputFiles !== true) {
        logger.info('[watcher] watchInputFiles not enabled — watcher inactive');
        return;
    }

    // Seed state from last known-good sync so we don't fire spuriously on start
    const seeded = seedBaseline(config);
    baselineMtimes = seeded;
    lastSeenMtimes = { ...seeded };
    lastChangeAt = null;

    // Reset event log activity but preserve historical timestamps
    eventLog.active = true;

    logger.info(
        `[watcher] Started — polling every ${String(POLL_INTERVAL_MS / 1000)}s, ` +
        `stability window ${String(STABILITY_WINDOW_MS / 1000)}s, ` +
        `cooldown ${String(COOLDOWN_MS / 1000)}s`,
    );

    // ── Tick ─────────────────────────────────────────────────────────────────
    // Every safeguard is wrapped. The interval must NEVER crash the process.
    function tick(): void {
        try {
            const current = readCurrentMtimes(config);

            // Step 1: did mtimes change since the last tick? (still being written)
            const changedSinceLastTick = !mtimesEqual(current, lastSeenMtimes);
            if (changedSinceLastTick) {
                lastSeenMtimes = current;
                lastChangeAt = Date.now();
                eventLog.lastDetectAt = Date.now();
                logger.info('[watcher] Input file change detected — waiting for write to settle');
                return; // file may still be writing; come back next tick
            }

            // Step 2: are current mtimes different from our baseline?
            const differsFromBaseline = !mtimesEqual(current, baselineMtimes);
            if (!differsFromBaseline) {
                // Nothing has changed since last successful sync; nothing to do
                return;
            }

            // Step 3: have mtimes been stable long enough? (handles multi-minute writes)
            if (lastChangeAt === null) lastChangeAt = Date.now();
            const stableFor = Date.now() - lastChangeAt;
            if (stableFor < STABILITY_WINDOW_MS) {
                const remaining = Math.ceil((STABILITY_WINDOW_MS - stableFor) / 1000);
                eventLog.lastSkipReason =
                    `waiting for write to settle (${String(Math.floor(stableFor / 1000))}s / ${String(STABILITY_WINDOW_MS / 1000)}s, ~${String(remaining)}s remaining)`;
                eventLog.lastSkipAt = Date.now();
                return;
            }

            // Step 4: cooldown gate — 5 min between watcher-triggered syncs
            const sinceLastTrigger = Date.now() - lastTriggerAt;
            if (lastTriggerAt > 0 && sinceLastTrigger < COOLDOWN_MS) {
                const remaining = Math.ceil((COOLDOWN_MS - sinceLastTrigger) / 1000);
                eventLog.lastSkipReason = `cooldown active (${String(remaining)}s remaining)`;
                eventLog.lastSkipAt = Date.now();
                return;
            }

            // Step 5: concurrency check — don't race a manual or scheduled sync.
            // We do NOT advance baselineMtimes here so the change is retried next tick.
            try {
                if (isBusy()) {
                    eventLog.lastSkipReason = 'sync already in progress — will retry next tick';
                    eventLog.lastSkipAt = Date.now();
                    return;
                }
            } catch {
                // isBusy throwing should not crash the tick; treat as not-busy
            }

            // Step 6: trigger
            baselineMtimes = { ...current };
            lastChangeAt = null;
            lastTriggerAt = Date.now();
            eventLog.lastTriggerAt = lastTriggerAt;
            eventLog.lastSkipReason = null;
            logger.info('[watcher] Input file change settled — triggering sync');

            onTrigger().catch((err: unknown) => {
                const message = err instanceof Error ? err.message : String(err);
                eventLog.lastErrorAt = Date.now();
                eventLog.lastErrorMessage = message;
                logger.error(`[watcher] Sync callback failed: ${message}`);
            });

        } catch (err: unknown) {
            // The interval must never throw — absorb and log everything
            const message = err instanceof Error ? err.message : String(err);
            eventLog.lastErrorAt = Date.now();
            eventLog.lastErrorMessage = message;
            logger.error(`[watcher] Tick error: ${message}`);
        }
    }

    activePoller = setInterval(() => {
        try {
            tick();
        } catch (err: unknown) {
            // Second-level catch: belt-and-braces in case setInterval itself has issues
            const message = err instanceof Error ? err.message : String(err);
            eventLog.lastErrorAt = Date.now();
            eventLog.lastErrorMessage = message;
            logger.error(`[watcher] Uncaught interval error: ${message}`);
        }
    }, POLL_INTERVAL_MS);
}

/**
 * Helper: resolve the absolute path for a config input key, mirroring how
 * the CLI resolves relative paths from the working directory.
 * Exported for use in server.ts if needed.
 */
export function resolveInputPath(config: EdvalToCanvasConfig, key: InputFileKey): string {
    return path.resolve(config.paths[key]);
}
