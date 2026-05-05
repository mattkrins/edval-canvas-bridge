import type { EdvalToCanvasConfig } from "@mattkrins/edval-canvas-contracts";
import Handlebars from "handlebars";
import type { HelperOptions } from "handlebars";

export type TemplateContext = Record<string, unknown>;
export type TemplateKey = keyof EdvalToCanvasConfig["template"];
export type IgnoreCategory = "staff" | "students" | "courses" | "sections";

export interface HandlebarsValidationResult {
  valid: boolean;
  output: string;
  error?: string;
}

export interface TemplateValidationSummary {
  results: Record<TemplateKey, HandlebarsValidationResult>;
  globalContext: TemplateContext;
  sectionContext: TemplateContext;
  hasErrors: boolean;
}

export type IgnoreValidationResults = Record<IgnoreCategory, HandlebarsValidationResult[]>;

const handlebars = Handlebars.create();

handlebars.registerHelper("find", (haystack: string, needle: string) => haystack.includes(needle));
handlebars.registerHelper("iff", function (
  this: unknown,
  v1: unknown,
  operator: string,
  v2: unknown,
  options: HelperOptions,
): unknown {
  switch (operator) {
    case "==": return v1 == v2 ? options.fn(this) as unknown : options.inverse(this) as unknown;
    case "===": return v1 === v2 ? options.fn(this) as unknown : options.inverse(this) as unknown;
    case "!=": return v1 != v2 ? options.fn(this) as unknown : options.inverse(this) as unknown;
    case "!==": return v1 !== v2 ? options.fn(this) as unknown : options.inverse(this) as unknown;
    case "<": return (v1 as number) < (v2 as number) ? options.fn(this) as unknown : options.inverse(this) as unknown;
    case "<=": return (v1 as number) <= (v2 as number) ? options.fn(this) as unknown : options.inverse(this) as unknown;
    case ">": return (v1 as number) > (v2 as number) ? options.fn(this) as unknown : options.inverse(this) as unknown;
    case ">=": return (v1 as number) >= (v2 as number) ? options.fn(this) as unknown : options.inverse(this) as unknown;
    case "&&": return Boolean(v1) && Boolean(v2) ? options.fn(this) as unknown : options.inverse(this) as unknown;
    case "||": return Boolean(v1) || Boolean(v2) ? options.fn(this) as unknown : options.inverse(this) as unknown;
    default: return options.inverse(this) as unknown;
  }
});

const SAMPLE_GLOBAL_CONTEXT: TemplateContext = {
  rotation: 1,
  year_number: 2025,
  year_digit: 25,
};

const SAMPLE_SECTION_CONTEXT: TemplateContext = {
  year: "10",
  code: "10MATH_25.A",
  membership: ["ST12345", "ST23456"],
  subject: "Mathematics",
  course: "MATH",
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
};

const SAMPLE_STAFF_CONTEXT: TemplateContext = {
  SFKEY: "SF12345",
  E_MAIL: "teacher@example.edu.au",
  PAYROLL_REC_NO: "PR12345",
  STAFF_STATUS: "ACTV",
  FIRST_NAME: "Taylor",
  PREF_NAME: "Tay",
  SURNAME: "Nguyen",
  START: "29/01/2024 09:00:00 AM",
  FINISH: "",
};

const SAMPLE_STUDENT_CONTEXT: TemplateContext = {
  STKEY: "ST12345",
  E_MAIL: "student@schools.vic.edu.au",
  ENTRY: "29/01/2024 09:00:00 AM",
  STATUS: "ACTV",
  FIRST_NAME: "Jordan",
  PREF_NAME: "Jordy",
  SURNAME: "Patel",
  EXIT_DATE: "",
};

export function validateHandlebarsTemplate(input: string, context: TemplateContext): HandlebarsValidationResult {
  if (!input) return { valid: true, output: "" };

  try {
    return {
      valid: true,
      output: handlebars.compile(input, { noEscape: true })(context),
    };
  } catch (error) {
    return {
      valid: false,
      output: "",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function validateTemplateFields(template: EdvalToCanvasConfig["template"]): TemplateValidationSummary {
  const globalContext = { ...SAMPLE_GLOBAL_CONTEXT };
  const sectionContext = { ...SAMPLE_GLOBAL_CONTEXT, ...SAMPLE_SECTION_CONTEXT };
  const results = {} as Record<TemplateKey, HandlebarsValidationResult>;

  results.term_id = validateHandlebarsTemplate(template.term_id, globalContext);
  results.rotation_id = validateHandlebarsTemplate(template.rotation_id, globalContext);

  results.course_id = validateHandlebarsTemplate(template.course_id, sectionContext);
  if (results.course_id.valid) sectionContext.course_id = results.course_id.output;

  results.section_id = validateHandlebarsTemplate(template.section_id, sectionContext);
  if (results.section_id.valid) sectionContext.section_id = results.section_id.output;

  results.course_short_name = validateHandlebarsTemplate(template.course_short_name, sectionContext);
  if (results.course_short_name.valid) sectionContext.course_short_name = results.course_short_name.output;

  results.course_long_name = validateHandlebarsTemplate(template.course_long_name, sectionContext);
  if (results.course_long_name.valid) sectionContext.course_long_name = results.course_long_name.output;

  results.section_name = validateHandlebarsTemplate(template.section_name, sectionContext);
  if (results.section_name.valid) sectionContext.section_name = results.section_name.output;

  return {
    results,
    globalContext,
    sectionContext,
    hasErrors: Object.values(results).some((result) => !result.valid),
  };
}

export function validateIgnoreEntry(
  category: IgnoreCategory,
  entry: string,
  sectionContext: TemplateContext,
): HandlebarsValidationResult {
  return validateHandlebarsTemplate(entry, getIgnoreContext(category, sectionContext));
}

export function validateIgnoreEntries(
  ignore: EdvalToCanvasConfig["ignore"],
  sectionContext: TemplateContext,
): IgnoreValidationResults {
  return {
    staff: ignore.staff.map((entry) => validateIgnoreEntry("staff", entry, sectionContext)),
    students: ignore.students.map((entry) => validateIgnoreEntry("students", entry, sectionContext)),
    courses: ignore.courses.map((entry) => validateIgnoreEntry("courses", entry, sectionContext)),
    sections: ignore.sections.map((entry) => validateIgnoreEntry("sections", entry, sectionContext)),
  };
}

export function hasIgnoreValidationErrors(results: IgnoreValidationResults): boolean {
  return Object.values(results).some((entries) => entries.some((entry) => !entry.valid));
}

function getIgnoreContext(category: IgnoreCategory, sectionContext: TemplateContext): TemplateContext {
  switch (category) {
    case "staff": return SAMPLE_STAFF_CONTEXT;
    case "students": return SAMPLE_STUDENT_CONTEXT;
    case "courses":
    case "sections": return sectionContext;
  }
}
