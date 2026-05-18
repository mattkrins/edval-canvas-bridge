import { afterEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  getFileMtime,
  getScheduleInfo,
  readSyncState,
  startScheduler,
  stopScheduler,
  writeSyncState,
} from "../src/schedule";
import { resolveInputPath } from "../src/watcher";
import {
  makeConfig,
  makeTempRoot,
  removeTempRoot,
  writeRequiredInputFiles,
} from "../../../test/fixtures";

const tempRoots: string[] = [];

const logger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
};

afterEach(() => {
  stopScheduler();
  vi.clearAllMocks();
  for (const root of tempRoots.splice(0)) {
    removeTempRoot(root);
  }
});

describe("schedule state files", () => {
  it("returns null for missing or invalid sync state", () => {
    const root = makeTempRoot();
    tempRoots.push(root);
    const staging = path.join(root, "staging");
    fs.mkdirSync(staging, { recursive: true });

    expect(readSyncState(staging)).toBeNull();

    fs.writeFileSync(path.join(staging, ".sync-state.json"), "{not json");
    expect(readSyncState(staging)).toBeNull();
  });

  it("writes source mtimes and reports last scheduled sync time", () => {
    const root = makeTempRoot();
    tempRoots.push(root);
    const config = makeConfig(root, { schedule: { cron: "0 6 * * *" } });
    fs.mkdirSync(config.paths.staging, { recursive: true });
    writeRequiredInputFiles(config);

    writeSyncState(config);

    const state = readSyncState(config.paths.staging);
    expect(state?.lastSyncAt).toEqual(expect.any(Number));
    expect(state?.mtimes.ST_8827).toBeGreaterThan(0);
    expect(state?.mtimes.SF_8827).toBeGreaterThan(0);
    expect(state?.mtimes.edvalJson).toBeGreaterThan(0);

    const info = getScheduleInfo(config);
    expect(info.nextRunAt).toEqual(expect.any(Number));
    expect(info.lastScheduledSyncAt).toBe(state?.lastSyncAt);
  });

  it("returns zero mtime for missing files and null next run for invalid cron", () => {
    const root = makeTempRoot();
    tempRoots.push(root);
    const config = makeConfig(root, { schedule: { cron: "not cron" } });

    expect(getFileMtime(path.join(root, "missing.csv"))).toBe(0);
    expect(getScheduleInfo(config)).toEqual({
      nextRunAt: null,
      lastScheduledSyncAt: null,
    });
  });
});

describe("scheduler startup", () => {
  it("does not throw or trigger work when no cron is configured", () => {
    const root = makeTempRoot();
    tempRoots.push(root);
    const config = makeConfig(root, { schedule: {} });
    const onTrigger = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);

    expect(() => { startScheduler(config, onTrigger, logger); }).not.toThrow();

    expect(onTrigger).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(expect.stringContaining("No cron expression configured"));
  });

  it("does not throw or trigger work when cron is invalid", () => {
    const root = makeTempRoot();
    tempRoots.push(root);
    const config = makeConfig(root, { schedule: { cron: "not cron" } });
    const onTrigger = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);

    expect(() => { startScheduler(config, onTrigger, logger); }).not.toThrow();

    expect(onTrigger).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('Invalid cron expression: "not cron"'));
  });
});

describe("watcher path helpers", () => {
  it("resolves configured input paths to absolute paths", () => {
    const root = makeTempRoot();
    tempRoots.push(root);
    const config = makeConfig(root, {
      paths: {
        ST_8827: "relative/ST_8827.csv",
        SF_8827: path.join(root, "absolute", "SF_8827.csv"),
        edvalJson: "relative/timetable.json",
      },
    });

    expect(resolveInputPath(config, "ST_8827")).toBe(path.resolve("relative/ST_8827.csv"));
    expect(resolveInputPath(config, "SF_8827")).toBe(path.join(root, "absolute", "SF_8827.csv"));
    expect(resolveInputPath(config, "edvalJson")).toBe(path.resolve("relative/timetable.json"));
  });
});
