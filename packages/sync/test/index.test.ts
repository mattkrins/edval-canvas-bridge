import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  EdvalToCanvas,
  mergeKnownConfigKeys,
  renderTemplate,
  type syncResults,
} from "../src/index";
import type { EdvalToCanvasConfig } from "@mattkrins/edval-canvas-contracts";
import {
  makeConfig,
  makeTempRoot,
  removeTempRoot,
  setFileModifiedDaysAgo,
  writeRequiredInputFiles,
} from "../../../test/fixtures";

const tempRoots: string[] = [];
let instance: EdvalToCanvas | null = null;
let originalStderrMaxListeners = 0;

function makeSync(root: string, overrides: Parameters<typeof makeConfig>[1] = {}): EdvalToCanvas {
  const config = makeConfig(root, overrides);
  instance = new EdvalToCanvas(config);
  return instance;
}

function makeResults(): syncResults {
  return {
    users: [
      {
        user_id: "ST12345",
        login_id: "student@schools.vic.edu.au",
        first_name: "Jordan",
        last_name: "Patel",
        email: "student@schools.vic.edu.au",
        status: "active",
        integration_id: "student",
        declared_user_type: "student",
      },
      {
        user_id: "SF12345",
        login_id: "teacher@example.edu.au",
        first_name: "Taylor",
        last_name: "Nguyen",
        email: "teacher@example.edu.au",
        status: "active",
        integration_id: "PR12345",
        declared_user_type: "teacher",
      },
    ],
    courses: [
      {
        course_id: "MATH_25",
        short_name: "Mathematics",
        long_name: "Mathematics (MATH_25)",
        status: "active",
        account_id: "",
        term_id: "2025",
      },
    ],
    sections: [
      {
        section_id: "10MATH_25.A",
        course_id: "MATH_25",
        name: "10MATH_25.A (Semester 1)",
        status: "active",
        start_date: "2025-01-01T00:00:00Z",
        end_date: "2025-12-31T00:00:00Z",
      },
    ],
    enrollments: [
      {
        course_id: "MATH_25",
        user_id: "ST12345",
        role: "student",
        section_id: "10MATH_25.A",
        status: "active",
        notify: "false",
      },
    ],
  };
}

beforeAll(() => {
  originalStderrMaxListeners = process.stderr.getMaxListeners();
  process.stderr.setMaxListeners(Math.max(originalStderrMaxListeners, 50));
});

beforeEach(() => {
  process.env["LOG_LEVEL"] = "silent";
});

afterAll(() => {
  process.stderr.setMaxListeners(originalStderrMaxListeners);
});

afterEach(async () => {
  vi.restoreAllMocks();
  if (instance !== null) {
    await instance.closeLogger();
    instance = null;
  }
  for (const root of tempRoots.splice(0)) {
    removeTempRoot(root);
  }
});

describe("sync config and template helpers", () => {
  it("merges known nested config keys and ignores unknown keys", () => {
    const root = makeTempRoot();
    tempRoots.push(root);
    const defaults = makeConfig(root);

    const merged = mergeKnownConfigKeys(structuredClone(defaults), {
      paths: {
        logs: path.join(root, "custom-logs"),
        unknownPath: "ignored",
      },
      cleanup: {
        logs: 2,
      },
      unknownTopLevel: true,
    } as Parameters<typeof mergeKnownConfigKeys<EdvalToCanvasConfig>>[1]);

    expect(merged.paths.logs).toBe(path.join(root, "custom-logs"));
    expect(merged.paths.backups).toBe(defaults.paths.backups);
    expect(merged.cleanup.logs).toBe(2);
    expect("unknownTopLevel" in merged).toBe(false);
    expect("unknownPath" in merged.paths).toBe(false);
  });

  it("renders configured Handlebars helpers for course and section IDs", () => {
    expect(renderTemplate({ course: "MATH", year_digit: 25 }, '{{#if (find course "_")}}{{course}}{{else}}{{course}}_{{year_digit}}{{/if}}')).toBe("MATH_25");
    expect(renderTemplate({ course: "MATH_25", year_digit: 25 }, '{{#if (find course "_")}}{{course}}{{else}}{{course}}_{{year_digit}}{{/if}}')).toBe("MATH_25");
    expect(renderTemplate({ rotation: 1 }, "{{#iff rotation '===' 1}}Semester 1{{else}}Other{{/iff}}")).toBe("Semester 1");
    expect(renderTemplate({}, "", "fallback")).toBe("fallback");
  });
});

describe("sync filesystem behavior", () => {
  it("initializes required working directories and writes Canvas CSV staging output", () => {
    const root = makeTempRoot();
    tempRoots.push(root);
    const config = makeConfig(root);
    writeRequiredInputFiles(config);
    const sync = makeSync(root);

    sync.Initialize();
    sync.stageToCanvas(makeResults());

    const usersCsv = fs.readFileSync(path.join(config.paths.staging, "to-canvas", "users.csv"), "utf8");
    expect(usersCsv).toContain("user_id,login_id,first_name,last_name,email,status,integration_id,declared_user_type");
    expect(usersCsv).toContain("ST12345,student@schools.vic.edu.au,Jordan,Patel");
  });

  it("removes stale backup and log files while retaining fresh files", () => {
    const root = makeTempRoot();
    tempRoots.push(root);
    const config = makeConfig(root, { cleanup: { logs: 1, backups: 1 } });
    fs.mkdirSync(config.paths.logs, { recursive: true });
    fs.mkdirSync(config.paths.backups, { recursive: true });

    const staleLog = path.join(config.paths.logs, "stale.log");
    const freshLog = path.join(config.paths.logs, "fresh.log");
    const staleBackup = path.join(config.paths.backups, "stale.zip");
    const freshBackup = path.join(config.paths.backups, "fresh.zip");
    for (const file of [staleLog, freshLog, staleBackup, freshBackup]) {
      fs.writeFileSync(file, "test");
    }
    setFileModifiedDaysAgo(staleLog, 3);
    setFileModifiedDaysAgo(staleBackup, 3);

    const sync = makeSync(root, { cleanup: { logs: 1, backups: 1 } });
    sync.cleanup();

    expect(fs.existsSync(staleLog)).toBe(false);
    expect(fs.existsSync(staleBackup)).toBe(false);
    expect(fs.existsSync(freshLog)).toBe(true);
    expect(fs.existsSync(freshBackup)).toBe(true);
  });
});

describe("sync diff and import safety", () => {
  it("returns only resources missing from existing Canvas data", async () => {
    const root = makeTempRoot();
    tempRoots.push(root);
    const sync = makeSync(root);
    const results = makeResults();

    const diff = await sync.diff(results, {
      users: [results.users[0]],
      courses: [],
      sections: [results.sections[0]],
      enrollments: [],
    });

    expect(diff.users.map((user) => user.user_id)).toEqual(["SF12345"]);
    expect(diff.courses.map((course) => course.course_id)).toEqual(["MATH_25"]);
    expect(diff.sections).toEqual([]);
    expect(diff.enrollments.map((enrollment) => enrollment.user_id)).toEqual(["ST12345"]);
  });

  it("rejects batch imports when a filter is enabled before any Canvas request", async () => {
    const root = makeTempRoot();
    tempRoots.push(root);
    const sync = makeSync(root);
    const fetchMock = vi.spyOn(globalThis, "fetch");
    sync.setFilter("student", "ST12345");

    await expect(sync.importToCanvas(makeResults(), { batch: true })).rejects.toThrow("Unable to batch sync with filter enabled.");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
