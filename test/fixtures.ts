import type { EdvalToCanvasConfig } from "../packages/contracts/src/index";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};

export function makeTempRoot(prefix = "edval-canvas-test-"): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function removeTempRoot(root: string): void {
  fs.rmSync(root, { recursive: true, force: true });
}

export function makeConfig(root: string, overrides: DeepPartial<EdvalToCanvasConfig> = {}): EdvalToCanvasConfig {
  const config: EdvalToCanvasConfig = {
    year: 2025,
    canvas: {
      endpoint: "https://canvas.example.test/api/v1/accounts/1",
      token: "test-token",
    },
    paths: {
      config: path.join(root, ".config"),
      logs: path.join(root, "logs"),
      staging: path.join(root, "staging"),
      backups: path.join(root, "backups"),
      ST_8827: path.join(root, "input", "ST_8827.csv"),
      SF_8827: path.join(root, "input", "SF_8827.csv"),
      edvalJson: path.join(root, "input", "timetable.json"),
    },
    template: {
      term_id: "{{year_number}}",
      rotation_id: "{{year_number}} Semester {{rotation}}",
      course_id: '{{#if (find course "_")}}{{course}}{{else}}{{course}}_{{year_digit}}{{/if}}',
      course_short_name: "{{#if subject}}{{subject}}{{else}}{{course_id}}{{/if}}",
      course_long_name: "{{subject}} ({{course_id}})",
      section_id: "{{code}}",
      section_name: "{{#if rotationBits}}{{code}} (Semester {{rotationBits}}){{else}}{{code}}{{/if}}",
    },
    ignore: {
      section_dates: false,
      next_year: false,
      staff: [],
      students: [],
      courses: [],
      sections: [],
    },
    autoenroll: {
      staff: [],
      students: [],
    },
    cleanup: {
      logs: 7,
      backups: 60,
    },
    schedule: {},
  };

  return {
    ...config,
    ...overrides,
    canvas: { ...config.canvas, ...overrides.canvas },
    paths: { ...config.paths, ...overrides.paths },
    template: { ...config.template, ...overrides.template },
    ignore: { ...config.ignore, ...overrides.ignore },
    autoenroll: { ...config.autoenroll, ...overrides.autoenroll },
    cleanup: { ...config.cleanup, ...overrides.cleanup },
    schedule: { ...config.schedule, ...overrides.schedule },
  };
}

export function writeRequiredInputFiles(config: EdvalToCanvasConfig): void {
  fs.mkdirSync(path.dirname(config.paths.ST_8827), { recursive: true });
  fs.writeFileSync(
    config.paths.ST_8827,
    [
      "STKEY,E_MAIL,ENTRY,STATUS,FIRST_NAME,PREF_NAME,SURNAME,EXIT_DATE",
      "ST12345,student@schools.vic.edu.au,29/01/2025 09:00:00 AM,ACTV,Jordan,Jordy,Patel,",
    ].join("\n"),
  );
  fs.writeFileSync(
    config.paths.SF_8827,
    [
      "SFKEY,E_MAIL,PAYROLL_REC_NO,STAFF_STATUS,FIRST_NAME,PREF_NAME,SURNAME,START,FINISH",
      "SF12345,teacher@example.edu.au,PR12345,ACTV,Taylor,Tay,Nguyen,29/01/2025 09:00:00 AM,",
    ].join("\n"),
  );
  fs.writeFileSync(
    config.paths.edvalJson,
    JSON.stringify({
      CurrentRotation: 1,
      timetable: [
        {
          year: "10",
          code: "10MATH_25.A",
          membership: ["ST12345"],
          subject: "Mathematics",
          course: "MATH_25",
          classId: "10MATHA",
          classtype: "class",
          rotationBits: 1,
          teacher: "SF12345",
          lessons: [
            {
              day: 1,
              year: "10",
              period: "1",
              class: "10MATHA",
              teacher: "SF12345",
              room: "B12",
            },
          ],
        },
      ],
    }),
  );
}

export function setFileModifiedDaysAgo(filePath: string, daysAgo: number): void {
  const time = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
  fs.utimesSync(filePath, time, time);
}
