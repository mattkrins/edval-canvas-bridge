import Fastify from 'fastify';
import * as fs from 'fs';
import * as path from 'path';
import type { EdvalToCanvasConfig } from '@mattkrins/edval-canvas-contracts';
import { EdvalToCanvas, canvasResource } from '@mattkrins/edval-canvas-sync';
import type { syncResults } from '@mattkrins/edval-canvas-sync';
import { startScheduler, writeSyncState, getScheduleInfo, getScheduleEventLog, readSyncState } from './schedule';
import { startWatcher, stopWatcher, getWatcherEventLog } from './watcher';

interface SyncRequest {
  debug?: boolean;
  interactive?: boolean;
  config?: string;
  all?: boolean;
  users?: boolean;
  courses?: boolean;
  sections?: boolean;
  enrollments?: boolean;
  conclude?: boolean;
  batch?: boolean;
  override?: boolean;
  batch_term?: string;
  filter_scope?: "staff" | "student" | "course" | "section";
  filter_value?: string;
  preview?: boolean;
}

interface SyncState {
  inProgress: boolean;
  phase: string;
  progress: number;
  startedAt: number;
  error?: string;
  detail?: string;
  jobProgress?: number;
  lastTickAt?: number;
  lastSkipReason?: string;
  lastErrorAt?: number;
  lastErrorMessage?: string;
}

function parseJsonLine(line: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(line);
    return typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

let syncState: SyncState = {
  inProgress: false,
  phase: 'idle',
  progress: 0,
  startedAt: 0,
};

let currentConfigPath: string = process.env["SYNC_CONFIG_PATH"] ?? ".config";
let currentConfig: EdvalToCanvasConfig | null = null;
let currentInstance: EdvalToCanvas | null = null;

let pendingClient: EdvalToCanvas | null = null;
let pendingResults: syncResults | null = null;
let pendingImportOptions: { batch?: boolean; override?: boolean; batch_term?: string } | null = null;

function loadConfig(options:
  { debug?: boolean, config: string } =
  { debug: false, config: ".config" }): EdvalToCanvasConfig {
  if (!fs.existsSync(options.config)){
    throw new Error("Config file was not found.");
  }
  try {
    const configFile = fs.readFileSync(options.config, 'utf8');
    const config = JSON.parse(configFile) as EdvalToCanvasConfig;
    return { ...options, ...config};
  } catch (error) {
    throw new Error(`Failed to load config: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

function createSyncInstance(config: EdvalToCanvasConfig): EdvalToCanvas {
  const instance = new EdvalToCanvas(config);
  try {
    instance.Initialize();
    instance.logger.info('Sync instance initialised — input files validated, staging directories ready');
  } catch (e) {
    instance.logger.warn(e as object, 'Sync instance initialised, but Initialize() failed — server will continue without validated input files');
  }
  return instance;
}

// ── Core sync logic (used by both the REST API and the scheduler) ─────────────

type SyncLogger = { info: (msg: string | object, ...args: unknown[]) => void; error: (msg: string | object, ...args: unknown[]) => void };

type NonPreviewSyncOptions = Pick<SyncRequest,
  'all' | 'users' | 'courses' | 'sections' | 'enrollments' |
  'conclude' | 'batch' | 'override' | 'batch_term' |
  'filter_scope' | 'filter_value' | 'config' | 'debug'
>;

async function runNonPreviewSync(
  options: NonPreviewSyncOptions,
  logger: SyncLogger,
  source: 'manual' | 'scheduled' = 'manual',
): Promise<{ errors: unknown[]; enabledResources: string[] }> {
  const { all, users, courses, sections, enrollments, conclude, batch, override, batch_term, filter_scope, filter_value, config, debug } = options;

  let enabledResources = Object.entries({ users, courses, sections, enrollments }).filter(([, value]) => value).map(([key]) => key);
  if (all) enabledResources = ["users", "courses", "sections", "enrollments"];

  let client: EdvalToCanvas | null = null;
  try {
    syncState = { inProgress: true, phase: 'initializing', progress: 0, startedAt: Date.now() };

    const resolvedConfig = config ?? currentConfigPath;
    currentConfigPath = resolvedConfig;
    const loadedConfig = loadConfig({ debug, config: resolvedConfig });
    currentConfig = loadedConfig;
    client = new EdvalToCanvas(loadedConfig);

    if (filter_scope && filter_value) {
      client.setFilter(filter_scope, filter_value);
    }

    logger.info(`[${source}] Beginning Edval to Canvas Sync...`);
    const results = await client.sync(enabledResources as canvasResource[], conclude, (phase, progress, detail) => {
      syncState.phase = phase;
      syncState.detail = detail;
      if (phase === 'exporting') {
        const isCanvasJobPoll = detail?.startsWith('Downloading ') || detail?.endsWith(' downloaded');
        if (isCanvasJobPoll) {
          syncState.jobProgress = progress;
        } else {
          syncState.progress = progress;
          syncState.jobProgress = undefined;
        }
      } else {
        syncState.progress = progress;
        syncState.jobProgress = undefined;
      }
    });

    const errors = await client.importToCanvas(results, { batch, override, batch_term }, (_phase, progress, detail) => {
      syncState.phase = 'uploading';
      syncState.progress = 80;
      syncState.jobProgress = progress;
      syncState.detail = detail;
    });

    await client.backup(errors);
    writeSyncState(loadedConfig);
    client.cleanup();

    syncState = { inProgress: false, phase: 'complete', progress: 100, startedAt: 0 };
    logger.info(`[${source}] Sync completed successfully`);

    return { errors, enabledResources };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error(error as object, `[${source}] Sync failed`);
    if (client) client.cleanup();
    syncState = { inProgress: false, phase: 'error', progress: syncState.progress, startedAt: 0, error: message };
    throw error;
  }
}

// ── Fastify server ────────────────────────────────────────────────────────────

export async function createServer(port: number = 3827) {
  const fastify = Fastify({
    logger: true,
  });

  const logger = fastify.log;
  let shuttingDown = false;

  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down sync service');
    stopWatcher();
    try {
      await fastify.close();
      await currentInstance?.closeLogger();
    } catch (error) {
      logger.error({ err: error, signal }, 'Failed during sync service shutdown');
      process.exitCode = 1;
    } finally {
      process.exit();
    }
  };

  // Trigger used by the scheduler. Errors propagate so schedule.ts's .catch()
  // can record them in its event log. The watcher uses its own busy-check via
  // the isBusy predicate passed below, so it doesn't share this wrapper.
  const scheduledTrigger = (): Promise<unknown> =>
    runNonPreviewSync({ all: true }, logger, 'scheduled');

  const isSyncBusy = (): boolean => syncState.inProgress;

  // Initialise config and start scheduler + watcher on server start
  try {
    currentConfig = loadConfig({ config: currentConfigPath });
    currentInstance = createSyncInstance(currentConfig);
    startScheduler(currentConfig, scheduledTrigger, logger);
    startWatcher(currentConfig, scheduledTrigger, isSyncBusy, logger);
  } catch (e) {
    logger.warn(e as object, 'Failed to load initial config — scheduler/watcher not started');
  }

  // Ensure the server exits cleanly when dev tools or service managers stop it.
  process.once('SIGTERM', () => { void shutdown('SIGTERM'); });
  process.once('SIGINT',  () => { void shutdown('SIGINT'); });
  process.once('SIGBREAK', () => { void shutdown('SIGBREAK'); });

  fastify.get('/health', () => {
    return { status: 'ok' };
  });

  fastify.get('/sync/status', () => {
    const scheduleInfo = currentConfig ? getScheduleInfo(currentConfig) : { nextRunAt: null, lastScheduledSyncAt: null };
    const schedEventLog = getScheduleEventLog();
    const watchEventLog = getWatcherEventLog();
    return {
      ...syncState,
      configPath: currentConfig ? path.resolve(currentConfigPath) : null,
      elapsedSeconds: syncState.inProgress
        ? Math.floor((Date.now() - syncState.startedAt) / 1000)
        : 0,
      nextRunAt: scheduleInfo.nextRunAt,
      lastScheduledSyncAt: scheduleInfo.lastScheduledSyncAt,
      lastTickAt: schedEventLog.lastTickAt,
      lastSkipAt: schedEventLog.lastSkipAt,
      lastSkipReason: schedEventLog.lastSkipReason,
      lastErrorAt: schedEventLog.lastErrorAt,
      lastErrorMessage: schedEventLog.lastErrorMessage,
      watcher: {
        active: watchEventLog.active,
        lastDetectAt: watchEventLog.lastDetectAt,
        lastTriggerAt: watchEventLog.lastTriggerAt,
        lastSkipAt: watchEventLog.lastSkipAt,
        lastSkipReason: watchEventLog.lastSkipReason,
        lastErrorAt: watchEventLog.lastErrorAt,
        lastErrorMessage: watchEventLog.lastErrorMessage,
      },
    };
  });

  fastify.get('/sync/inputs', async (_request, reply) => {
    if (!currentConfig) {
      return await reply.status(503).send({ error: 'Config not loaded', files: [], lastSyncAt: null });
    }
    const config = currentConfig;

    const INPUT_FILE_META = {
      ST_8827:   { label: 'CASES21 Students' },
      SF_8827:   { label: 'CASES21 Staff' },
      edvalJson: { label: 'Edval Timetable' },
    } as const;

    const state = readSyncState(config.paths.staging);
    const files = (Object.keys(INPUT_FILE_META) as Array<keyof typeof INPUT_FILE_META>).map((key) => {
      const filePath = config.paths[key];
      let size: number | null = null;
      let exists = false;
      let mtime: number | null = null;

      try {
        const stat = fs.statSync(filePath);
        exists = true;
        size = stat.size;
        mtime = stat.mtimeMs;
      } catch {
        // missing / unreadable — leave defaults
      }

      const baselineMtime = state?.mtimes[key] ?? 0;
      const modifiedSinceLastSync = mtime !== null && mtime > baselineMtime;

      return {
        key,
        label: INPUT_FILE_META[key].label,
        path: filePath,
        exists,
        mtime,
        size,
        modifiedSinceLastSync,
      };
    });

    return await reply.send({
      files,
      lastSyncAt: state?.lastSyncAt ?? null,
    });
  });

  fastify.post('/config/reload', async (_request, reply) => {
    try {
      const loaded = loadConfig({ config: currentConfigPath });
      await currentInstance?.closeLogger();
      currentConfig = loaded;
      currentInstance = createSyncInstance(currentConfig);
      startScheduler(currentConfig, scheduledTrigger, logger);
      startWatcher(currentConfig, scheduledTrigger, isSyncBusy, logger);
      logger.info(`Config reloaded from ${currentConfigPath}`);
      return await reply.status(200).send({ reloaded: true, path: currentConfigPath });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.warn(`Config reload failed: ${message}`);
      return await reply.status(400).send({ reloaded: false, error: message });
    }
  });

  fastify.post<{ Body: SyncRequest }>('/sync', async (request, reply) => {
    // Atomic check-and-set: prevent concurrent sync starts
    if (syncState.inProgress) {
      return await reply.status(409).send({
        error: "A sync is already in progress.",
        phase: syncState.phase,
        progress: syncState.progress,
      });
    }

    if (pendingResults !== null) {
      return await reply.status(409).send({ error: "A sync is awaiting review. Confirm or cancel it first." });
    }

    let client: EdvalToCanvas | null = null;
    try {
      const options = request.body;
      const { all, users, courses, sections, enrollments, conclude, batch, override, batch_term, filter_scope, filter_value, config, debug, preview } = options;

      let enabledResources = Object.entries({ users, courses, sections, enrollments }).filter(([, value]) => value).map(([key]) => key);
      if (all) enabledResources = ["users", "courses", "sections", "enrollments"];

      if (enabledResources.length <= 0) {
        return await reply.status(400).send({
          error: "At least one resource must be selected.",
          resources: ["users", "courses", "sections", "enrollments"]
        });
      }

      // Validate filter: must provide both scope and value together
      if (!!filter_scope !== !!filter_value) {
        return await reply.status(400).send({
          error: "Both filter_scope and filter_value must be provided together."
        });
      }

      // Filter and batch mode are mutually exclusive
      if (batch && filter_scope) {
        return await reply.status(400).send({
          error: "Batch mode and filter cannot be used together."
        });
      }

      // Preview path: run sync then diff without uploading
      if (preview) {
        syncState = { inProgress: true, phase: 'initializing', progress: 0, startedAt: Date.now() };

        const resolvedConfig = config ?? currentConfigPath;
        currentConfigPath = resolvedConfig;
        const loadedConfig = loadConfig({ debug, config: resolvedConfig });
        currentConfig = loadedConfig;
        client = new EdvalToCanvas(loadedConfig);

        if (filter_scope && filter_value) {
          client.setFilter(filter_scope, filter_value);
        }

        logger.info("[manual] Beginning Edval to Canvas Sync (preview) from API...");
        const results = await client.sync(enabledResources as canvasResource[], conclude, (phase, progress, detail) => {
          syncState.phase = phase;
          syncState.detail = detail;
          if (phase === 'exporting') {
            const isCanvasJobPoll = detail?.startsWith('Downloading ') || detail?.endsWith(' downloaded');
            if (isCanvasJobPoll) {
              syncState.jobProgress = progress;
            } else {
              syncState.progress = progress;
              syncState.jobProgress = undefined;
            }
          } else {
            syncState.progress = progress;
            syncState.jobProgress = undefined;
          }
        });

        const diffResults = await client.diff(results);
        const diffSummary = {
          users:       { total: results.users.length,       new: diffResults.users.length },
          courses:     { total: results.courses.length,     new: diffResults.courses.length },
          sections:    { total: results.sections.length,    new: diffResults.sections.length },
          enrollments: { total: results.enrollments.length, new: diffResults.enrollments.length },
        };
        pendingClient = client;
        pendingResults = results;
        pendingImportOptions = { batch, override, batch_term };
        syncState = { inProgress: false, phase: 'pending_review', progress: 80, startedAt: 0 };
        return await reply.status(202).send({ status: 'pending_review', diff: diffSummary, records: diffResults });
      }

      // Non-preview path
      const { errors, enabledResources: processed } = await runNonPreviewSync(
        { all, users, courses, sections, enrollments, conclude, batch, override, batch_term, filter_scope, filter_value, config, debug },
        logger,
        'manual',
      );

      return await reply.status(200).send({
        success: true,
        message: "Sync completed successfully",
        results: {
          resourcesProcessed: processed,
          errorCount: errors.length,
          errors,
        }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // runNonPreviewSync already updated syncState and cleaned up client on error.
      // For the preview path the client may not have been cleaned up yet.
      if (client && syncState.phase !== 'error') client.cleanup();
      if (syncState.phase !== 'error') {
        syncState = { inProgress: false, phase: 'error', progress: syncState.progress, startedAt: 0, error: message };
      }
      return await reply.status(500).send({ error: message });
    }
  });

  fastify.post('/sync/confirm', async (_request, reply) => {
    if (!pendingResults || !pendingClient) {
      return await reply.status(409).send({ error: "No sync is pending review." });
    }
    syncState = { inProgress: true, phase: 'uploading', progress: 80, startedAt: Date.now() };
    try {
      const client = pendingClient;
      const results = pendingResults;
      const importOptions = pendingImportOptions ?? {};
      pendingClient = null;
      pendingResults = null;
      pendingImportOptions = null;

      const errors = await client.importToCanvas(results, importOptions, (_phase, progress, detail) => {
        syncState.phase = 'uploading';
        syncState.progress = 80;
        syncState.jobProgress = progress;
        syncState.detail = detail;
      });
      const resourcesProcessed = (Object.entries(results) as [string, unknown[]][])
        .filter(([, v]) => v.length > 0).map(([k]) => k);
      await client.backup(errors);
      if (currentConfig) writeSyncState(currentConfig);
      client.cleanup();
      syncState = { inProgress: false, phase: 'complete', progress: 100, startedAt: 0 };
      return await reply.status(200).send({
        success: true,
        message: "Sync completed successfully",
        results: { resourcesProcessed, errorCount: errors.length, errors },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      pendingClient?.cleanup();
      pendingClient = null; pendingResults = null; pendingImportOptions = null;
      syncState = { inProgress: false, phase: 'error', progress: syncState.progress, startedAt: 0, error: message };
      return await reply.status(500).send({ error: message });
    }
  });

  fastify.post('/sync/cancel', async (_request, reply) => {
    if (pendingClient) pendingClient.cleanup();
    pendingClient = null;
    pendingResults = null;
    pendingImportOptions = null;
    syncState = { inProgress: false, phase: 'idle', progress: 0, startedAt: 0 };
    return reply.send({ cancelled: true });
  });

  // ── Log browsing ──────────────────────────────────────────────────────────────

  function readFileTail(filePath: string, maxBytes = 4096): string {
    try {
      const fd = fs.openSync(filePath, 'r');
      const stat = fs.fstatSync(fd);
      const size = stat.size;
      if (size === 0) { fs.closeSync(fd); return ''; }
      const readSize = Math.min(maxBytes, size);
      const buf = Buffer.alloc(readSize);
      fs.readSync(fd, buf, 0, readSize, size - readSize);
      fs.closeSync(fd);
      return buf.toString('utf8');
    } catch {
      return '';
    }
  }

  function inferLogStatus(filePath: string): { status: 'error' | 'warning' | 'success' | 'empty'; error?: string } {
    try {
      const stat = fs.statSync(filePath);
      if (stat.size === 0) return { status: 'empty' };
    } catch {
      return { status: 'empty' };
    }

    const tail = readFileTail(filePath);
    const lines = tail.split('\n').filter(l => l.trim().startsWith('{'));

    let hasWarning = false;
    for (const line of [...lines].reverse()) {
      try {
        const entry = JSON.parse(line) as { level?: number; msg?: string; error?: unknown };
        const level = typeof entry.level === 'number' ? entry.level : 0;
        if (level >= 50) {
          const errorMsg =
            typeof entry.msg === 'string' ? entry.msg :
            typeof entry.error === 'string' ? entry.error : 'Unknown error';
          return { status: 'error', error: errorMsg };
        }
        if (level >= 40) {
          hasWarning = true;
        }
      } catch { /* non-JSON line */ }
    }

    return { status: hasWarning ? 'warning' : 'success' };
  }

  function resolveInstance(): EdvalToCanvas | null {
    if (currentInstance) return currentInstance;
    if (currentConfig) {
      currentInstance = createSyncInstance(currentConfig);
      return currentInstance;
    }
    return null;
  }

  fastify.get('/logs', async (_request, reply) => {
    const instance = resolveInstance();
    if (!instance) return await reply.status(503).send({ error: 'Config not loaded' });

    const logsDir = instance.getLogPath();
    if (!fs.existsSync(logsDir)) return await reply.send([]);

    const files = fs.readdirSync(logsDir).filter(f => f.endsWith('.log'));

    const runs = files.map(file => {
      const id = file.replace(/\.log$/, '');
      const filePath = path.join(logsDir, file);
      const stat = fs.statSync(filePath);
      const isCurrentRun =
        syncState.inProgress &&
        syncState.startedAt > 0 &&
        stat.mtimeMs >= syncState.startedAt;
      const { status, error } = isCurrentRun
        ? { status: 'in_progress' as const, error: undefined }
        : inferLogStatus(filePath);
      return {
        id,
        startedAt: stat.birthtimeMs || stat.mtimeMs,
        size: stat.size,
        status,
        error,
      };
    });

    runs.sort((a, b) => b.startedAt - a.startedAt);
    return await reply.send(runs);
  });

  fastify.get<{
    Params: { id: string };
    Querystring: { offset?: string; limit?: string; level?: string; search?: string };
  }>('/logs/:id', async (request, reply) => {
    const instance = resolveInstance();
    if (!instance) return await reply.status(503).send({ error: 'Config not loaded' });

    const { id } = request.params;
    if (!/^[\w.-]+$/.test(id)) {
      return await reply.status(400).send({ error: 'Invalid log ID' });
    }

    const filePath = path.join(instance.getLogPath(), `${id}.log`);
    if (!fs.existsSync(filePath)) {
      return await reply.status(404).send({ error: 'Log not found' });
    }

    const offset = Math.max(0, parseInt(request.query.offset ?? '0', 10) || 0);
    const limit = Math.min(500, Math.max(1, parseInt(request.query.limit ?? '200', 10) || 200));
    const minLevel = request.query.level ? parseInt(request.query.level, 10) : null;
    const search = request.query.search?.toLowerCase() || null;

    const content = fs.readFileSync(filePath, 'utf8');
    const allLines = content.split('\n').filter(l => l.trim().startsWith('{'));

    const entries = allLines
      .map(line => parseJsonLine(line))
      .filter((e): e is Record<string, unknown> => e !== null)
      .filter(e => minLevel === null || (typeof e['level'] === 'number' && e['level'] >= minLevel))
      .filter(e => search === null || JSON.stringify(e).toLowerCase().includes(search));

    return await reply.send({
      total: entries.length,
      entries: entries.slice(offset, offset + limit),
    });
  });

  fastify.get('/backups', async (_request, reply) => {
    try {
      const instance = resolveInstance();
      if (!instance || !currentConfig) return await reply.status(503).send({ error: 'Config not loaded' });

      const backupsDir = instance.getBackupPath();
      const retentionDays = currentConfig.cleanup.backups ?? null;

      if (!fs.existsSync(backupsDir)) {
        return await reply.send({ path: backupsDir, retentionDays, items: [] });
      }

      const files = fs.readdirSync(backupsDir).filter(f => f.endsWith('.zip'));
      const items = files.map(file => {
        const id = file.replace(/\.zip$/, '');
        const stat = fs.statSync(path.join(backupsDir, file));
        return { id, createdAt: stat.birthtimeMs || stat.ctimeMs, size: stat.size };
      });
      items.sort((a, b) => b.createdAt - a.createdAt);
      return await reply.send({ path: backupsDir, retentionDays, items });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.error(error as object, `[/backups] Failed to list backups: ${message}`);
      return await reply.status(500).send({ error: message });
    }
  });

  const address = await fastify.listen({ port, host: '0.0.0.0' });
  logger.info(`Server listening on ${address}`);

  return fastify;
}

export async function startServer(options: { port?: number, config?: string, debug?: boolean } = {}) {
  const port = options.port || 3827;
  await createServer(port);
}
