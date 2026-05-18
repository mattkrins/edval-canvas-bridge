import type { EdvalToCanvasConfig } from '@mattkrins/edval-canvas-contracts';
import { confirm, prompt } from '@mattkrins/edval-canvas-utils';

import * as fs from "fs";
import * as path from "path";
import cliProgress from "cli-progress";
import Papa from "papaparse";
import dayjs from 'dayjs';
import Handlebars from "handlebars";
import { oraPromise } from 'ora';
import archiver from "archiver";
import pino from "pino";
import pretty from 'pino-pretty';

function getAppVersion(): string {
    try {
        const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../package.json"), "utf-8")) as { version?: unknown };
        return typeof pkg.version === "string" && pkg.version.trim() ? pkg.version : "0.0.0";
    } catch {
        return "0.0.0";
    }
}

const CANVAS_USER_AGENT = `edval-canvas-bridge/${getAppVersion()}`;

export class EdvalToCanvas {
    /** Is the sync running in debug mode? */
    private debug: boolean = false;
    public logger: pino.Logger;
    private id: string;
    public closeLogger: ()=>Promise<void>;
    /** Is the sync running in user interactive mode? */
    private interactive: boolean = false;
    /** Handlebars {@link template} structure used by sync */
    private template: template;
    /** Filter to limit sync to a specific user, course or section. */
    private filter?: { scope: "staff" | "student" | "course"| "section", value: string };
    /** Scope for which resource group the sync will be limited to. */
    private queue: canvasResource[] = ["users", "courses", "sections", "enrollments"];
    /**
     * Upload queue order to maintain dependency hierarchy.  
     * Must be in this order. Enrollments need a user and a section, sections need a course.  
     * Uploading outside this order will generate a number of SIS data errors.
    */
    private order: canvasResource[] = ["users", "courses", "sections", "enrollments"] as const satisfies canvasResource[];
    private staging = {
        fromEdval: "from-edval",
        fromCases21: "from-cases21",
        fromCanvas: "from-canvas",
        toCanvas: "to-canvas",
    };
    /** {@link EdvalToCanvasConfig} */
    private config: EdvalToCanvasConfig = {
        canvas: {
            endpoint: "https://domain.instructure.com/api/v1/accounts/1",
            token: process.env.CANVAS_SIS_TOKEN || "18992~abc123",
        },
        paths: {
            config: "./.config",
            logs: "./logs/",
            staging: "./staging/",
            backups: "./backups/",
            ST_8827: "./input/ST_8827.csv",
            SF_8827: "./input/SF_8827.csv",
            edvalJson: "./input/timetable.json",
        },
        template: {
            term_id: "{{year_number}}",
            rotation_id: "{{year_number}} Semester {{rotation}}",
            course_id: '{{#if (find course "_") }}{{course}}{{else}}{{course}}_{{year_digit}}{{/if}}',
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
    /** Resource cache for holding Canvas data */
    private cache: EdvalToCanvasCache<unknown>  = {};
    /** Default configuration variables for {@link EdvalToCanvas} class */
    public defaultConfig: EdvalToCanvasConfig = { ...this.config };
    /**
     * Creates a new EdvalToCanvas instance.  
     * Initializes default configuration, template variables, and runtime flags.  
     * Configuration values can optionally be overridden via the `options` parameter.
     * @param options - Optional runtime configuration overrides and flags.
    */
    constructor(options?: EdvalToCanvasOptions) {
        const year = dateZ().getFullYear();
        this.template = { rotation: 1, year_number: year , year_digit: year % 100 };
        // Enable verbose console logs if configured.
        this.debug = options?.debug || false;
        // Enable interactive mode if configured.
        this.interactive = options?.interactive || false;
        // Build staging paths
        if (options){
            // Remove unknown config options.
            const config = filterUnknownKeys(options, this.config);
            // Merge provided options into config.
            this.config = mergeKnownConfigKeys(this.config, config);
        }
        this.staging.fromEdval = path.join(this.config.paths.staging, this.staging.fromEdval);
        this.staging.fromCases21 = path.join(this.config.paths.staging, this.staging.fromCases21);
        this.staging.fromCanvas = path.join(this.config.paths.staging, this.staging.fromCanvas);
        this.staging.toCanvas = path.join(this.config.paths.staging, this.staging.toCanvas);
        this.id = new Date().toISOString().replace(/[:.]/g, '-');
        const { logger, close } = this.createLogger();
        this.logger = logger;
        this.closeLogger = close;
        if (this.debug) this.logger.level = 'debug';
    }
    /**
     * Performs an HTTP request against the Canvas API and returns the parsed response.
     * @param method - The HTTP method to use (e.g. `"get"`, `"post"`). Defaults to `"get"`.
     * @param path - The relative API path appended to the configured Canvas endpoint.
     * @param options - Fetch options controlling request behavior and payload handling.
     * @remarks  
     * - By default, the request assumes a JSON response and will call `response.json()`.
     * - If `options.json === false`, the response is returned as raw text instead.
     * - If `options.json` is an object, it will be serialized and sent as the request body.
    */
    private async request<T = unknown>(method: HttpMethod = "get", path: string = "", options: fetchOptions = {}): Promise<T> {
        // Should we parse the response as JSON? Default true.
        const parseJson = options.parseJson !== false;
        // Are we sending a JSON request? Default true.
        const jsonBody: boolean = options.json !== false;
        const { headers: optionHeaders, ...requestOptions } = options;
        const headers = new Headers(optionHeaders);
        headers.set("Authorization", `Bearer ${this.config.canvas.token}`);
        if (!headers.has("User-Agent")) headers.set("User-Agent", CANVAS_USER_AGENT);
        if (jsonBody && !(options.body instanceof FormData) && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
        const response = await fetch( (options.url) ? options.url : `${this.config.canvas.endpoint}/${path}`, {
            method,
            headers,
            ...((jsonBody && typeof options.json === "object" ) ? { body: JSON.stringify(options.json) }: {}),
            ...requestOptions,
        });
        if (!response.ok) {
            const errorBody: unknown = parseJson ? await response.json() as unknown : await response.text();
            throw new Error(`Canvas API error: ${String(response.status)} ${response.statusText}`, { cause: errorBody });
        }
        return (parseJson ? (await response.json()) : (await response.text())) as T;
    }
    /**
     * Creates a pino logging interface
     * @returns A logger interface.
    */
    private createLogger() {
        const logsPath = this.getLogPath();
        const logPath = path.join(logsPath, `${this.id}.log`);
        if (!fs.existsSync(logsPath)) fs.mkdirSync(logsPath, { recursive: true });
        const fileStream = fs.createWriteStream(logPath, { flags: 'a' });
        const streams = pino.multistream([
            { stream: pretty({ colorize: true, sync: true, destination: process.stderr }) },
            { stream: fileStream },
        ]);
        const logger = pino({ level: process.env.LOG_LEVEL || 'info' }, streams);
        const close = async (error?: string) => {
            if (error) logger.error({ error }, "Terminated unexpectedly.");
            return new Promise<void>((resolve, reject) => {
                fileStream.on('finish', resolve);
                fileStream.on('error', reject);
                fileStream.end();
            });
        };
        return { logger, close };
    }
    /**
     * Returns the absolute path to the directory where sync log files are written.
     * @returns Absolute path of the configured logs directory for this sync instance.
    */
    public getLogPath(): string {
        return path.resolve(this.config.paths.logs);
    }
    /**
     * Returns the absolute path to the directory where sync backup archives are written.
     * @returns Absolute path of the configured backups directory for this sync instance.
    */
    public getBackupPath(): string {
        return path.resolve(this.config.paths.backups);
    }

    /**
     * Evaluates a Handlebars expression and logs useful context when rendering fails.
     * @param template - Data context used to evaluate the expression.
     * @param input - Handlebars expression to evaluate.
     * @param label - Config field or sync stage that supplied the expression.
     * @param def - Default value returned when the expression is empty.
    */
    private compileTemplate(template: object, input: string, label: string, def?: string): string {
        try {
            return compile(template, input, def);
        } catch (error) {
            this.logger.error({
                error,
                label,
                expression: input,
                context: this.getTemplateLogContext(template),
            }, "Handlebars template evaluation failed");
            throw error;
        }
    }

    /**
     * Builds a small, stable summary of a template context for error logs.
     * @param template - Data context used for a Handlebars render.
     * @returns Identifying values and available keys for troubleshooting.
    */
    private getTemplateLogContext(template: object): object {
        const context = template as Record<string, unknown>;
        const identifiers = [
            "course",
            "code",
            "course_id",
            "section_id",
            "STKEY",
            "SFKEY",
            "E_MAIL",
            "rotation",
            "rotationBits",
            "year_number",
            "year_digit",
        ];
        const summary: Record<string, unknown> = {};
        for (const key of identifiers) {
            if (context[key] !== undefined) summary[key] = context[key];
        }
        summary.keys = Object.keys(context).sort();
        return summary;
    }

    /**
     * Executes the synchronization workflow Edval and Canvas.  
     * @param queue - Canvas resource types to synchronize.  
     * Defaults to `["users", "courses", "sections", "enrollments"]`.
     * @param conclude - Set to true to conclude / complete all courses and enrollments in this sync.  
     * @returns A collection of generated resources ready for SIS import.
     * @remarks
     * When `interactive` mode is enabled the user will be prompted for:
     * - confirmation steps
     * - filtering by SIS ID
     * - previewing differences before staging.
    */
    /**
     * Sets a filter to limit sync results to a specific user, course, or section.
     * Used by non-interactive callers (e.g. the HTTP server) to scope the sync programmatically.
     * @param scope - Resource type to filter by: "staff", "student", "course", or "section".
     * @param value - SIS ID of the resource to filter to.
     */
    public setFilter(scope: "staff" | "student" | "course" | "section", value: string): void {
        if (!value.trim()) throw new Error("Filter value must not be empty.");
        this.filter = { scope, value };
    }

    public async sync( queue: canvasResource[] = ["users", "courses", "sections", "enrollments"], conclude?: boolean, onProgress?: ProgressCallback) {
        this.queue = queue;
        this.logger.info("Sync started");
        onProgress?.('initializing', 0);
        try {
            this.Initialize();
        } catch (e) {
            this.logger.warn(e, "Initialization failed");
            if (!this.interactive) {
                throw new Error("Failed to initialize sync inputs and staging directories.", { cause: e });
            }
            const confirmed = await confirm("Continue anyway?");
            if (!confirmed) throw Error("Failed to Initialize.", { cause: e });
        }
        this.logger.info({ scope: queue }, `Sync Scope: [ ${queue.join(", ")} ]`);
        this.logger.info({ endpoint: this.config.canvas.endpoint }, `Sync Endpoint: ${this.config.canvas.endpoint}`);
        onProgress?.('exporting', 5, "Connecting to Canvas...");
        if (!this.interactive || await confirm("Export from Canvas?", { initial: true })) await this.exportFromCanvas(queue, onProgress);
        onProgress?.('exporting', 30, "Export complete");
        if (this.interactive && conclude){
            this.logger.warn("Warning: This sync will conclude / complete all courses and enrollments in this sync.");
            if (!(await confirm("Confirm bulk conclusion?"))) throw Error("Aborted bulk conclusion..");
        }
        // Use resources from memory, otherwise load from disk.
        onProgress?.('loading', 35, "Loading resource cache...");
        for (const resource of queue) {
            try { this.cache[resource] = this.cache[resource] || await openCSV<user>(`${this.staging.fromCanvas}/${resource}.csv`); }
            catch(e: unknown) { this.logger.warn({ resource, path: `${this.staging.fromCanvas}/${resource}.csv` }, `Failed to load resource from disk: ${String(e)}`); }
        }
        if (!this.interactive || await confirm("Copy sources?", { initial: true })) this.copyToStaging();
        onProgress?.('loading', 45, "Loading timetable data...");
        const { rotation, total_rotations, timetable } = await this.loadTimetable();
        const year = await this.inferYear( timetable );
        this.template = { rotation, year_number: year, year_digit: year % 100, };
        if (this.interactive) {
            const scope = await prompt<string>({
                type: 'select',
                message: 'Sync a specific user, course or section?',
                choices: [
                    { title: 'No', value: 'no' },
                    { title: 'Staff', value: 'staff' },
                    { title: 'Student', value: 'student' },
                    { title: 'Course', value: 'course' },
                    { title: 'Section', value: 'section' },
                ]
            });
            if (scope !== "no") {
                if (!scope) throw Error("Scope was not defined.");
                const value = await prompt<string>({type: 'text', message: `SIS ID of ${scope}:` });
                this.filter = { scope: (scope as "staff" | "student" | "course" | "section"), value };
            }
        }
        const results: syncResults = { users: [], courses: [], sections: [], enrollments: [] };
        onProgress?.('processing', 55, "Starting resource processing...");
        const { rotations, term_id } = await this.getTerms(year, total_rotations);
        if (queue.includes("users")) {
            onProgress?.('processing', 60, "Generating users...");
            results.users = await this.getUsers();
            onProgress?.('processing', 60, `${String(results.users.length)} users`);
        }
        if (queue.includes("courses")) {
            onProgress?.('processing', 65, "Generating courses...");
            results.courses = this.getCourses(timetable, term_id, conclude);
            onProgress?.('processing', 65, `${String(results.courses.length)} courses`);
        }
        if (queue.includes("sections")) {
            onProgress?.('processing', 68, "Generating sections...");
            results.sections = this.getSections(timetable, rotations);
            onProgress?.('processing', 68, `${String(results.sections.length)} sections`);
        }
        if (queue.includes("enrollments")) {
            onProgress?.('processing', 70, "Generating enrollments...");
            results.enrollments = this.getEnrollments(timetable, rotations, conclude);
            onProgress?.('processing', 70, `${String(results.enrollments.length)} enrollments`);
        }
        // remove courses/sections which have no enrollments — only when enrollments were part of this sync
        onProgress?.('processing', 75, "Filtering results...");
        if (queue.includes("enrollments")) {
            const enrolledCourseIds = new Set(results.enrollments.map(e => e.course_id));
            results.courses = results.courses.filter( course => enrolledCourseIds.has(course.course_id) );

            const enrolledSectionIds = new Set(results.enrollments.map(e => e.section_id));
            results.sections = results.sections.filter( section => enrolledSectionIds.has(section.section_id) );
        }
        //results.sections = results.sections.filter(section => !results.enrollments.some(enrollment => enrollment.section_id === section.section_id));
        onProgress?.('processing', 80, "Processing complete");
        return results;
        //await this.backup();
        //await this.cleanup();
    }
    /**
     * Initializes the working environment for synchronization.  
     * Creates required staging and backup directories and verifies that
     * required input files exist before the sync process begins.
     * @throws Error if a required directory cannot be created or
     * if any configured input file cannot be located.
    */
    public Initialize() {
        // Build working directory structure
        this.logger.debug("Building working directory structure...");
        const folders = [
            this.config.paths.staging,
            this.config.paths.backups,
            this.config.paths.logs,
            this.staging.fromEdval,
            this.staging.fromCases21,
            this.staging.fromCanvas,
            this.staging.toCanvas,
        ];
        for (const folder of folders) {
            const folderPath = path.resolve(folder);
            if (!fs.existsSync(folderPath)) {
                this.logger.warn({ folderPath }, `Making directory`);
                try {
                    fs.mkdirSync(folder, { recursive: true });
                } catch (e) {
                    this.logger.error({ folderPath }, `Failed to create directory`);
                    throw Error(e as string, { cause: e });
                }
            }
        }
        // Test input file paths
        this.logger.debug("Testing input file paths...");
        const files = [
            this.config.paths.ST_8827,
            this.config.paths.SF_8827,
            this.config.paths.edvalJson,
        ];
        for (const file of files) {
            if (!fs.existsSync(file)) throw Error(`Failed to read ${file}. \n(If the file is on a share, try using path \\\\\\\\host\\\\file instead of \\\\host\\file)`);
        }
    }
    /**
     * Loads and initializes timetable data from the staged Edval export.  
     * Reads the staged `timetable.json` file, parses it into the internal  
     * {@link timetable} structure, determines the current timetable rotation,  
     * and sorts the section list by course and section code.
     * @returns An object containing:
     * - `rotation` — the active timetable rotation
     * - `total_rotations` — the highest rotation value detected in the timetable
     * - `timetable` — the sorted list of {@link EdvalSection} records
    */
    private async loadTimetable(): Promise<{ rotation: number, total_rotations: number, timetable: EdvalSection[] }> {
        this.logger.debug("Loading timetable...");
        try {
            const timetableFile = fs.readFileSync(`${this.staging.fromEdval}/timetable.json`);
            const json = JSON.parse(String(timetableFile)) as timetable;
        // The current rotation of the timetable.
        let rotation = json.CurrentRotation;
        this.logger.debug({ rotation }, "Inferred rotation");
        if (this.interactive) rotation = await prompt<number>({ type: "number", message: "Set rotation:", initial: rotation, min: 1, max: 2 });
        const timetable = json.timetable;
        timetable.sort((a, b) => {
            if (a.course !== b.course) return a.course.localeCompare(b.course);
            return a.code.localeCompare(b.code);
        });
            this.logger.debug({ rotation }, `Timetable loaded and initialized`);
            // Total number of rotations in timetable.
            const total_rotations = timetable.reduce((max, item) => item.rotationBits > max ? item.rotationBits : max, 0);
            return { rotation, total_rotations, timetable };
        } catch (e) {
            const errorMsg = e instanceof Error ? e.message : String(e);
            this.logger.error({ error: errorMsg }, "Failed to load timetable");
            throw new Error(`Failed to load or parse timetable.json: ${errorMsg}`, { cause: e });
        }
    }
    /**
     * Copies source sync files into the staging directories. 
     * @returns A promise that resolves once all files have been successfully copied.
    */
    private copyToStaging(): void {
        this.logger.debug("Copying data to staging...");
        const load: { name: string, from: string, to: string }[] = [
            { name: 'timetable', from: this.config.paths.edvalJson, to: `${this.staging.fromEdval}/timetable.json` },
            { name: 'student', from: this.config.paths.ST_8827, to: `${this.staging.fromCases21}/ST_8827.csv` },
            { name: 'staff', from: this.config.paths.SF_8827, to: `${this.staging.fromCases21}/SF_8827.csv` },
        ];
        for (const { from, to, name } of load) {
            try {
                fs.copyFileSync(from, to);
                this.logger.debug({ name }, `Copied data to staging`);
            } catch (e) {
                this.logger.error({ name, from, to, err: e }, `Failed to copy data`);
                throw new Error(`Failed to copy ${name} from ${from} to ${to}`, { cause: e });
            }
        }
    }
    /**
     * Exports SIS resources from Canvas and writes the resulting CSV files to disk.
     * @param queue - Optional list of Canvas resource names to export. Defaults to the internal queue.
     * @example await exportFromCanvas("users", "courses", "sections", "enrollments");
    */
    private async exportFromCanvas( queue?: canvasResource[], onProgress?: ProgressCallback ): Promise<void> {
        this.logger.debug({ queue: queue || this.queue }, `Exporting resources from Canvas`);
        // Generate a report for each resource in the queue, track the progress and download the data.
        const { multibar, tracker } = this.buildTracker();
        for (const name of queue || this.queue) {
            const { id } = await this.request<sisImport>("post", "/reports/sis_export_csv", {
                json: {
                    parameters: {
                        enrollment_term_id: '',
                        [name]: '1',
                        locale: 'en-AU',
                        extra_text: `Term: All Terms; Reports: ${name} `
                    }
                }
            });
            const bar = multibar.create(100, 0, { name, id, failures: 0 });
            tracker[name] = { id, bar, progress: 0, failures: 0, requests: 0, complete: false };
        }
        const finish = async (name: string, url: string) => {
            const data = await this.request<string>("get", "", { parseJson: false, url });
            const csv = Papa.parse<object[]>(data, { header: true });
            this.cache[name as canvasResource] = csv.data;
            fs.writeFileSync(`${this.staging.fromCanvas}/${name}.csv`, data);
        }
        await this.track(tracker, "/reports/sis_export_csv", finish, onProgress, 'exporting');
        multibar.stop();
        this.logger.info("Export complete.")
    }
    /** Creates a CLI multibar progress display and an empty tracker map for monitoring async Canvas jobs. */
    private buildTracker() {
        const multibar = new cliProgress.MultiBar({
            clearOnComplete: true,
            hideCursor: true,
            format: ' >> [\u001b[32m{bar}\u001b[0m] | request: {requests} | resource: {name} | id: {id} | failures: {failures} | progress {value}/{total}',
        }, cliProgress.Presets.shades_grey);
        const tracker: { [x: string]: {id: number, bar: cliProgress.SingleBar, progress: number, failures: number, requests: number, complete: boolean } } = {}
        return { multibar, tracker };
    }
    /**
     * Polls a Canvas API path until all tracked jobs reach 100% progress.
     * @param tracker - Map of active jobs to monitor.
     * @param path - API path used to poll job status.
     * @param onFinished - Optional callback invoked with the job name and attachment URL when a job completes.
     * @throws {Error} If any job exceeds 3 consecutive failures, or if polling ends before all jobs complete.
    */
    private async track( tracker: tracker, path: string, onFinished?: (name: string, url: string)=>Promise<void>, onProgress?: ProgressCallback, phase: 'exporting' | 'uploading' = 'uploading' ) {
        let tracking = true;
        const complete = () => {
            const length = Object.keys(tracker).length;
            const finished = Object.values(tracker).filter(item => item.progress >= 100).length;
            return finished >= length;
        }
        let wait = 1000;
        const maxDuration = 10 * 60 * 1000; // 10 minutes
        const maxDurationMinutes = maxDuration / 1000 / 60;
        const startTime = Date.now();
        while ( tracking ) {
            if (Date.now() - startTime > maxDuration) {
                throw new Error(`Canvas job tracking timeout: jobs did not complete within ${String(maxDurationMinutes)} minutes`);
            }
            for (const [name, { id, bar }] of Object.entries(tracker)) {
                if (tracker[name].complete) continue;
                try {
                    tracker[name].requests ++;
                    const { progress, attachment } = await this.request<sisImport>("get", `${path}/${String(id)}`);
                    if (progress >= 100 && attachment){
                        try {
                            if (onFinished) {
                                onProgress?.(phase, progress, phase === 'exporting' ? `Downloading ${name}...` : "Uploading SIS data to Canvas...");
                                await onFinished(name, attachment.url);
                                onProgress?.(phase, progress, phase === 'exporting' ? `${name} downloaded` : "Upload complete");
                            }
                            tracker[name].complete = true;
                        } catch (e) {
                            this.logger.error(e, "Tracking finish callback failed");
                            throw Error(e as string, { cause: e });
                        }
                    }
                    tracker[name].progress = progress;
                    bar.update(progress, { requests: tracker[name].requests });
                    if (phase === 'exporting') {
                        onProgress?.(phase, progress, `Downloading ${name}...`);
                    } else {
                        onProgress?.(phase, progress, "Uploading SIS data to Canvas...");
                    }
                } catch  {
                    tracker[name].failures ++;
                    bar.update({ failures: tracker[name].failures });
                    wait += 500;
                    if (tracker[name].failures > 3) {
                        tracking = false;
                        break;
                    }
                } finally { await sleep(wait); }
                if (complete()){
                    tracking = false;
                    break;
                }
            }
        }
        if (!complete()) throw Error("Failed.");
    }
    /**
     * Retrieves or creates Canvas enrollment terms used for the timetable year.  
     * A base term (year) and rotation terms (semester/rotation structure)
     * are generated using the configured Handlebars templates.
     * @param year - Academic year used to construct term identifiers.
     * @param total_rotations - Number of timetable rotations detected.
     * @returns An object containing:
     * - `term_id`: the base year term SIS ID
     * - `rotations`: a map of rotation bit → Canvas term
     * @remarks
     * Missing terms will automatically be created in Canvas.
    */
    private async getTerms(year: number, total_rotations: number): Promise<{rotations: {[rotationbit: number]: term}, term_id: string }> {
        this.logger.info("Loading terms....");
        const getTerms = this.request<{ enrollment_terms: term[] }>("get", "/terms");
        const { enrollment_terms: terms } = await oraPromise(getTerms);
        const term_id = this.compileTemplate(this.template, this.config.template.term_id, "template.term_id");
        await this.getOrCreateTerm(term_id, terms, year);
        const rotations: { [rotationbit: number]: term } = {};
        for (let rotation = 1; rotation <= total_rotations; rotation++) {
            const id = this.compileTemplate({ ...this.template, rotation }, this.config.template.rotation_id, "template.rotation_id");
            const term = await this.getOrCreateTerm(id, terms, year);
            rotations[rotation] = term;
        } return { rotations, term_id };
    }
    /**
     * Retrieves an existing Canvas enrollment term or creates it if missing.  
     * @param id - SIS term identifier.
     * @param terms - Existing Canvas terms retrieved from the API.
     * @param year - Academic year used to construct default start/end dates.
     * @returns The Canvas term object.
     * @throws Error if the term cannot be created and does not already exist.
    */
    private async getOrCreateTerm(id: string, terms: term[], year: number): Promise<term> {
        const term = terms.find(term => term.sis_term_id===id);
        if (term) return term;
        if (this.interactive) {
            const confirmed = await confirm(`Term ${id} was not found in Canvas. Create the term?`, { initial: true });
            if (!confirmed) throw Error("Sync unable to proceed without term data.");
        }
        this.logger.warn({ termId: id }, `Creating missing term`);
        const createTerm = this.request<term>("post", "/terms", {
            json: {
                enrollment_term : {
                    name: id,
                    sis_term_id: id,
                    start_at: `${String(year)}-01-01T00:00:00Z`,
                    end_at: `${String(year)}-12-31T00:00:00Z`,
                }
            }
        });
        try { return await oraPromise(createTerm); } catch (error) { throw Error(`Failed to create term ${id}. Sync unable to proceed without term data.`, { cause: error }); }
    }
    /**
     * Attempts to infer the academic year from timetable course codes.
     * The method analyzes course identifiers containing a year suffix  
     * (e.g. `MATH_25`) and selects the most frequently occurring value.
     * If inference fails the current year is used as a fallback.
     * @param timetable - Edval timetable sections.
     * @returns The detected academic year.
    */
    private async inferYear( timetable: EdvalSection[] ): Promise<number> {
        let year = dateZ().getFullYear();
        if (this.config.year){ year = this.config.year; this.logger.info({ year }, `Year override set`); return year;}
        try {
            const years: { [k: string]: number } = {};
            let highest;
            for (const section of timetable) {
                const split = section.course.split("_")
                if (split.length>1){
                    if (!years[split[1]]){ years[split[1]] = 0; highest = split[1]; }
                    years[split[1]] ++;
                }
            }
            for (const [k, v] of Object.entries(years)) {
                if (!highest) highest = k;
                if ( v >  years[highest]) highest = k;
            }
            year = highest ?  Number(`20${highest}`) : year;
            this.logger.info({ year }, "Inferred timetable year");
        } catch (error) {
            this.logger.warn(error, `Failed to infer year. Failing over to ${String(year)}`);
        }
        if (this.interactive) year = await prompt<number>({ type: "number", message: "Set Year:", initial: year });
        return year;
    }
    /**
     * Generates the Canvas `users.csv` dataset.  
     * Combines processed staff and student records into a single SIS import-compatible array.  
     * Existing Canvas users are loaded from the export cache to determine whether inactive users should still be included.
     * @returns List of Canvas user objects.
    */
    private async getUsers(): Promise<user[]> {
        this.logger.debug("Generating users...");
        const userCache = this.cache['users'] as user[];
        const canvas_users: { [sis_id: string]: user } = {};
        for (const user of userCache) canvas_users[user.user_id] = user;
        const staff = await this.getStaff(canvas_users);
        const students = await this.getStudents(canvas_users);
        const users = [...staff, ...students ];
        return users;
    }
    private shouldIgnoreStaff(user: CASES_staff): boolean {
        for (const expression of this.config.ignore.staff) {
            if (this.compileTemplate(user, expression, "ignore.staff") === 'true') return true;
        }
        return false;
    }

    /**
     * Processes CASES21 staff export data and generates Canvas user records.
     * @param canvas_users - Existing Canvas users indexed by SIS ID.
     * @returns Array of Canvas staff user records.
    */
    private async getStaff(canvas_users: {[sis_id: string]: user | undefined}): Promise<user[]> {
        if (this.filter?.scope === "student") return [];
        this.logger.debug("Getting staff...");
        if (this.interactive && (this.filter?.scope !== "staff") && !await confirm("Include staff?", { initial: true })) return [];
        const today = dayjs();
        const users: user[] = [];
        const rows = await openCSV<CASES_staff>(this.config.paths.SF_8827);
        this.logger.debug({ count: rows.length }, "staff found in SF_8827.");
        const idList: string[] = [];
        const duplicates: string[] = [];
        for (const user of rows) {
            if (idList.includes(user.SFKEY)){ duplicates.push(user.SFKEY); continue;}
            idList.push(user.SFKEY);
            if (this.filter?.scope === "staff" && user.SFKEY !== this.filter.value) continue;
            if (!user.E_MAIL) continue; // We don't care about users who are missing the email field.
            if (!isActive(user.STAFF_STATUS) || user.FINISH) { // User has LEFT, we may not care about them...
                if (!canvas_users[user.SFKEY]) continue; // User does not already exist in Canvas, do not add them.
                if (user.FINISH) {
                    const left = dayjs(user.FINISH, 'D/M/YYYY hh:mm:ss A'); // User exists in Canvas, when did they leave?
                    if (left.isBefore(today.subtract(1, 'year'))) continue; // If they left over a year ago, ignore them.
                }
            }
            if (this.shouldIgnoreStaff(user)) continue;
            users.push({
                user_id: user.SFKEY, // user_id
                login_id: user.E_MAIL, // login_id
                first_name: user.PREF_NAME||user.FIRST_NAME, // first_name
                last_name: user.SURNAME, // last_name
                email: user.E_MAIL, // email
                status: isActive(user.STAFF_STATUS) ? "active" : "suspended", // status
                integration_id: user.PAYROLL_REC_NO, // integration_id
                declared_user_type: "teacher", // declared_user_type
            })
        }
        this.logger.debug({ viable: users.length, ignored: rows.length - users.length }, "Staff processing complete");
        return users;
    }
    private shouldIgnoreStudents(user: CASES_student): boolean {
        for (const expression of this.config.ignore.students) {
            if (this.compileTemplate(user, expression, "ignore.students") === 'true') return true;
        }
        return false;
    }

    /**
     * Processes CASES21 student export data and generates Canvas user records.
     * @param canvas_users - Existing Canvas users indexed by SIS ID.
     * @returns Array of Canvas student user records.
    */
    private async getStudents(canvas_users: {[sis_id: string]: user | undefined}): Promise<user[]> {
        if (this.filter?.scope === "staff") return [];
        this.logger.debug("Getting students...");
        if (this.interactive && (this.filter?.scope !== "student") && !await confirm("Include students?", { initial: true })) return [];
        const today = dayjs();
        const users: user[] = [];
        const rows = await openCSV<CASES_student>(this.config.paths.ST_8827);
        this.logger.debug({ count: rows.length }, "students found in ST_8827.");
        const idList: string[] = [];
        const duplicates: string[] = [];
        for (const user of rows) {
            if (idList.includes(user.STKEY)){ duplicates.push(user.STKEY); continue;}
            idList.push(user.STKEY);
            if (this.filter?.scope === "student" && user.STKEY !== this.filter.value) continue;
            if (!user.E_MAIL) continue; // We don't care about users who are missing the email field.
            if (!user.E_MAIL.includes("@schools.vic.edu.au")) continue; // We don't care about users who don't have an @schools email.
            if (!user.ENTRY) continue; // We don't care about users who are missing the start date field.
            if (!isActive(user.STATUS) || user.EXIT_DATE) { // User is inactive, we may not care about them...
                if (!canvas_users[user.STKEY]) continue; // User does not already exist in Canvas, do not add them.
                if (user.EXIT_DATE) {
                    const left = dayjs(user.EXIT_DATE, 'D/M/YYYY hh:mm:ss A'); // User exists already, when did they leave?
                    if (left.isBefore(today.subtract(1, 'year'))) continue; // If they left over a year ago, we don't care.
                }
            }
            if (this.shouldIgnoreStudents(user)) continue;
            if (this.config.ignore.next_year) {
                const start = dayjs(user.ENTRY, 'D/M/YYYY hh:mm:ss A');
                const sameYear = start.isSame(today, 'year');
                if (!sameYear) continue; // Don't create users starting next year.
            }
            const idFromEmail = user.E_MAIL.split("@")[0];
            users.push({
                user_id: user.STKEY, // user_id
                login_id: user.E_MAIL, // login_id
                first_name: user.PREF_NAME || user.FIRST_NAME, // first_name
                last_name: user.SURNAME, // last_name
                email: user.E_MAIL, // email
                status: isActive(user.STATUS) ? "active" : "suspended", // status
                integration_id: idFromEmail, // integration_id
                declared_user_type: "student", // declared_user_type
            })
        }
        this.logger.debug({ viable: users.length, ignored: rows.length - users.length }, "Student processing complete");
        return users;
    }
    /**
     * Evaluates ignore expressions against a template context.
     * @param tests - Array of Handlebars expressions returning `"true"` when matched.
     * @param template - Data context used to evaluate the expressions.
     * @returns `true` if any ignore expression evaluates to `"true"`.
    */
    private shouldIgnore( tests: string[], template: object ): boolean {
        for (const expression of tests) { if (this.compileTemplate(template, expression, "ignore.expression") === 'true') return true; }
        return false;
    }
    /**
     * Builds a template context for a timetable section.  
     * The context merges global template values with section properties  
     * and evaluates configured Handlebars templates for identifiers and names.  
     * @param section - Edval timetable section.
     * @returns A fully hydrated template object used for resource generation.
    */
    private buildSectionTemplate( section: EdvalSection ): template  {
        const template = { ...this.template, ...section };
        template.course_id = this.compileTemplate(template, this.config.template.course_id, "template.course_id");
        template.section_id = this.compileTemplate(template, this.config.template.section_id, "template.section_id");
        template.course_short_name = this.compileTemplate(template, this.config.template.course_short_name, "template.course_short_name");
        template.course_long_name = this.compileTemplate(template, this.config.template.course_long_name, "template.course_long_name");
        template.section_name = this.compileTemplate(template, this.config.template.section_name, "template.section_name");
        return template as template;
    }
    /**
     * Determines whether a section contains a specific staff member.
     * @param section - Edval timetable section.
     * @param user - Staff SIS ID.
     * @returns `true` if the staff member is assigned as the primary teacher or appears in any lesson.
    */
    private hasStaff( section: EdvalSection, user: string ) {
        if (section.teacher === user) return true;
        for (const lesson of section.lessons) {
            if (lesson.teacher === user) return true;
        } return false;
    }
    /**
     * Determines whether a section contains a specific student.
     * @param section - Edval timetable section.
     * @param user - Student SIS ID.
     * @returns `true` if the student exists in the section membership list.
    */
    private hasStudent( section: EdvalSection, user: string ) {
        for (const student of (section.membership || [])) {
            if (student === user) return true;
        } return false;
    }
    /**
     * Generates the Canvas `courses.csv` dataset.
     * Courses are derived from timetable sections and deduplicated by their generated SIS course identifier.
     * @param timetable - Edval timetable sections.
     * @param term_id - Canvas SIS term identifier.
     * @param conclude - Set to true to conclude / complete courses.  
     * @returns Array of Canvas course records.
    */
    private getCourses( timetable: EdvalSection[], term_id: string, conclude?: boolean ): course[] {
        this.logger.debug("Generating courses...");
        const duplicates: string[] = [];
        const ignored: string[] = [];
        const courses: course[] = [];
        for (const section of timetable) {
            const template = this.buildSectionTemplate(section);
            if (!template.course_id) continue;
            if (this.filter?.scope === "course" && template.course_id !== this.filter.value){ ignored.push(`${template.course_id}: course filtered`); continue; }
            if (this.filter?.scope === "section" && template.section_id !== this.filter.value){ ignored.push(`${template.course_id}: section filtered`); continue; }
            if (this.filter?.scope === "staff" && !this.hasStaff(section, this.filter.value) ){ ignored.push(`${template.course_id}: staff filtered`); continue; }
            if (this.filter?.scope === "student" && !this.hasStudent(section, this.filter.value) ){ ignored.push(`${template.course_id}: student filtered`); continue; }
            if (this.shouldIgnore(this.config.ignore.courses, template)){ ignored.push(`${template.course_id} course ignored`); continue; }
            if (duplicates.includes(template.course_id)) continue;
            duplicates.push(template.course_id);
            if (!template.course_short_name || !template.course_long_name) { ignored.push(`${template.course_id} invalid`); continue; }
            courses.push({
                course_id: template.course_id,
                short_name: template.course_short_name,
                long_name: template.course_long_name,
                status: conclude ? 'completed' : 'active',
                account_id: 'NoFaculty',
                term_id: term_id
            });
        }
        this.logger.debug({ viable: courses.length, ignored: ignored.length }, "Course generation complete");
        return courses;
    }
    /**
     * Generates the Canvas `sections.csv` dataset.  
     * Section start and end dates are derived from rotation terms unless date handling is disabled in configuration.
     * @param timetable - Edval timetable sections.
     * @param rotations - Mapping of rotation bits to Canvas terms.
     * @returns Array of Canvas section records.
    */
    private getSections( timetable: EdvalSection[], rotations: { [rotationbit: number]: term | undefined } ): section[] {
        this.logger.debug("Generating sections.csv...");
        const sections: section[] = [];
        const ignored: string[] = [];
        const noDates: string[] = [];
        const ignoreDates = this.config.ignore.section_dates;
        for (const section of timetable) {
            const template = this.buildSectionTemplate(section);
            if (!template.section_id) continue;
            if (this.filter?.scope === "course" && template.course_id !== this.filter.value){ ignored.push(`${template.section_id}: course filtered`); continue; }
            if (this.filter?.scope === "section" && template.section_id !== this.filter.value){ ignored.push(`${template.section_id}: section filtered`); continue; }
            if (this.filter?.scope === "staff" && !this.hasStaff(section, this.filter.value) ){ ignored.push(`${template.section_id}: staff filtered`); continue; }
            if (this.filter?.scope === "student" && !this.hasStudent(section, this.filter.value) ){ ignored.push(`${template.section_id}: student filtered`); continue; }
            if ( this.shouldIgnore(this.config.ignore.courses, template) ){ ignored.push(`${template.section_id} course ignored`); continue; }
            if ( this.shouldIgnore(this.config.ignore.sections, template) ){ ignored.push(`${template.section_id} section ignored`); continue; }
            const startDate = (!section.rotationBits || ignoreDates) ? '' : (rotations[section.rotationBits]||{}).start_at || '';
            const finishDate = (!section.rotationBits || ignoreDates) ? '' : (rotations[section.rotationBits]||{}).end_at || '';
            if (startDate===""||finishDate==="") noDates.push(template.section_id);
            if (!template.course_id || !template.section_name) { ignored.push(`${template.section_id} invalid`); continue; }
            sections.push({
                section_id: template.section_id,
                course_id: template.course_id,
                name: template.section_name,
                status: 'active',
                start_date: startDate,
                end_date: finishDate
            });
        }
        this.logger.debug({ viable: sections.length, noDates: noDates.length, ignored: ignored.length }, "Section generation complete");
        return sections;
    }
    /**
     * Generates the Canvas `enrollments.csv` dataset.  
     * Creates teacher and student enrollments for each timetable section  
     * and optionally applies automatic enrollments configured in `autoenroll`.
     * @param timetable - Edval timetable sections.
     * @param rotations - Mapping of rotation bits to Canvas terms.
     * @param conclude - Set to true to conclude / complete enrollments.  
     * @returns Array of Canvas enrollment records.
    */
    private getEnrollments( timetable: EdvalSection[], rotations: { [rotationbit: number]: term | undefined }, conclude?: boolean ): enrollment[] {
        this.logger.debug("Generating enrollments.csv...");
        const enrollments: enrollment[] = [];
        const ignored: string[] = [];
        const teachers: string[] = [];
        const students: string[] = [];
        const now = new Date();
        let completedCount = 0;
        for (const section of timetable) {
            const template = this.buildSectionTemplate(section);
            if (!template.course_id || !template.section_id) continue;
            if (this.filter?.scope === "course" && template.course_id !== this.filter.value){ ignored.push(`${template.course_id},${template.section_id}: course filtered`); continue; }
            if (this.filter?.scope === "section" && template.section_id !== this.filter.value){ ignored.push(`${template.course_id},${template.section_id}: section filtered`); continue; }
            if (this.filter?.scope === "staff" && !this.hasStaff(section, this.filter.value) ){ ignored.push(`${template.course_id},${template.section_id}: staff filtered`); continue; }
            if (this.filter?.scope === "student" && !this.hasStudent(section, this.filter.value) ){ ignored.push(`${template.course_id},${template.section_id}: student filtered`); continue; }
            if ( this.shouldIgnore(this.config.ignore.courses, template) ){ ignored.push(`${template.course_id},${template.section_id}: course ignored`); continue; }
            if ( this.shouldIgnore(this.config.ignore.sections, template) ){ ignored.push(`${template.course_id},${template.section_id}: section ignored`); continue; }
            const startDate = !section.rotationBits ? '' : (rotations[section.rotationBits]||{}).start_at || '';
            const previousFinishDate = !section.rotationBits ? '' : (rotations[section.rotationBits-1]||{}).end_at || '';
            const prevTermEnded = (startDate !== '' && previousFinishDate !== '') ? new Date(previousFinishDate) < now : false;
            if (this.filter?.scope !== "student" ) {
                // Enroll Teachers
                // A class must have a teacher.
                if (!section.teacher || section.teacher == "") { ignored.push(`${template.course_id},${template.section_id}: no teacher`); continue; }
                if (!teachers.includes(section.teacher)) teachers.push(section.teacher);
                enrollments.push({
                    course_id: template.course_id,
                    user_id: section.teacher,
                    role: "teacher",
                    section_id: template.section_id,
                    status: conclude ? "completed" : "active",
                    notify: "false"
                });
                for (const lesson of section.lessons) {
                    if (!lesson.teacher || lesson.teacher === "" || lesson.teacher == section.teacher) continue;
                    if (!teachers.includes(lesson.teacher)) teachers.push(lesson.teacher);
                    enrollments.push({
                        course_id: template.course_id,
                        user_id: lesson.teacher,
                        role: "teacher",
                        section_id: template.section_id,
                        status: "active",
                        notify: "false"
                    });
                }
            }
            if (this.filter?.scope !== "staff" ) {
                // Enroll Students
                /**
                 * If no semester bit, set as active  
                 * If semester bit same as current semester bit, set as active  
                 * If previous term is still active, set as active  
                 * If enrollment is for a Teacher, set as active  
                 * Otherwise, set as completed / read only
                */
                const activeFlag = (section.rotationBits || template.rotation) === template.rotation ? "active" : ( prevTermEnded ?  "completed" : "active" );
                if (activeFlag === "completed") completedCount++;
                for (const student of (section.membership || [])) {
                    if (this.filter?.scope === "student" && student !== this.filter.value ) continue;
                    if (!students.includes(student)) students.push(student);
                    enrollments.push({
                        course_id: template.course_id,
                        user_id: student,
                        role: 'student',
                        section_id: template.section_id,
                        status: activeFlag,
                        notify: 'false'
                    });
                }
            }
        }
        let autoCount: number = 0;
        // Custom / Auto enrollments
        for (const course of this.config.autoenroll.staff) {
            for (const teacher of teachers) {
                enrollments.push({
                    course_id: course,
                    user_id: teacher,
                    role: 'student',
                    section_id: "",
                    status: "active",
                    notify: 'false'
                });
                autoCount++;
            }
        }
        for (const course of this.config.autoenroll.students) {
            for (const student of students) {
                enrollments.push({
                    course_id: course,
                    user_id: student,
                    role: 'student',
                    section_id: "",
                    status: "active",
                    notify: 'false'
                });
                autoCount++;
            }
        }
        this.logger.debug({ viable: enrollments.length, ignored: ignored.length, completed: completedCount, auto: autoCount, teachers: teachers.length, students: students.length }, "Enrollment generation complete");
        return enrollments;
    }
    /**
     * Compares generated resources against the cached Canvas export.
     * @param results - Generated sync resources.
     * @returns A subset of resources that do not already exist in Canvas.
     * @remarks
     * This method is primarily used in interactive mode to preview
     * what new records would be created during a sync.
    */
    async diff( results: syncResults, existing?: Partial<syncResults> ): Promise<syncResults> {
        const diff: syncResults = { users: [], courses: [], sections: [], enrollments: [] };
        const cache = existing ?? this.cache;
        if (results.users.length>0) {
            const ids = ((cache.users ?? []) as user[]).map(({user_id}) => user_id);
            const idSet = new Set(ids);
            diff.users = results.users.filter(({user_id}) => !idSet.has(user_id));
        }
        if (results.courses.length>0) {
            const ids = ((cache.courses ?? []) as course[]).map(({course_id}) => course_id);
            const idSet = new Set(ids);
            diff.courses = results.courses.filter(({course_id}) => !idSet.has(course_id));
        }
        if (results.sections.length>0) {
            const ids = ((cache.sections ?? []) as section[]).map(({section_id}) => section_id);
            const idSet = new Set(ids);
            diff.sections = results.sections.filter(({section_id}) => !idSet.has(section_id));
        }
        if (results.enrollments.length>0) {
            const ids = ((cache.enrollments ?? []) as enrollment[]).map(e => `${e.user_id}${e.course_id}${e.section_id}`);
            const idSet = new Set(ids);
            diff.enrollments = results.enrollments.filter(e => !idSet.has(`${e.user_id}${e.course_id}${e.section_id}`));
        }
        const totalNew = diff.users.length + diff.courses.length + diff.sections.length + diff.enrollments.length;
        this.logger.info({ users: results.users.length, courses: results.courses.length, sections: results.sections.length, enrollments: results.enrollments.length }, "Sync summary");
        if (totalNew > 0) {
            this.logger.info({ newUsers: diff.users.length, newCourses: diff.courses.length, newSections: diff.sections.length, newEnrollments: diff.enrollments.length }, "New resources to create");
            if (this.interactive && (await confirm("Preview new resources?"))) {
                const value = await prompt({
                    type: 'multiselect',
                    message: 'Select resources to preview',
                    min: 1,
                    choices: [
                        { title: 'Users', value: 'users' },
                        { title: 'Courses', value: 'courses' },
                        { title: 'Sections', value: 'sections' },
                        { title: 'Enrollments', value: 'enrollments' }
                    ],
                    hint: '- Space to select. Return to submit\n'
                });
                for (const resource of value as canvasResource[]  ) this.logger.info({ resource, data: diff[resource] }, `Previewing new ${resource}`);
            }
        } else {
            this.logger.info("Sync contains no new resources.");
        }
        return diff;
    }
    /**
     * Serializes sync results to CSV files in the Canvas staging directory.
     * @param results - The sync results containing the records to stage for each resource type.
    */
    stageToCanvas( results: syncResults ) {
        this.logger.debug("Writing resources to staging area...");
        const resources = {
            users: [ ["user_id", "login_id", "first_name", "last_name", 'email', 'status', 'integration_id', 'declared_user_type'] ],
            courses: [ ["course_id", "short_name", "long_name", "status", 'account_id', 'term_id'] ],
            sections: [ ["section_id", "course_id", "name", "status", "start_date", "end_date"] ],
            enrollments: [ ["course_id", "user_id", "role", "section_id", 'status', 'notify'] ],
        };
        for (const resource of this.order) {
            if (results[resource].length <= 0) continue;
            const resourceArray = results[resource].map(e => Object.keys(e).map(key => e[key as keyof typeof e]) );
            const joinedArray = [ ...resources[resource], ...resourceArray ];
            try {
                const csv = Papa.unparse(joinedArray);
                fs.writeFileSync(`${this.staging.toCanvas}/${resource}.csv`, csv);
                this.logger.info({ count: results[resource].length, path: `${this.staging.toCanvas}/${resource}.csv` }, `Wrote ${resource} to disk`);
            }
            catch(e: unknown) { this.logger.warn({ resource, path: `${this.staging.toCanvas}/${resource}.csv` }, `Failed to write resource to disk: ${String(e)}`); }
        }
    }
    /**
     * Stages, compresses, and uploads sync results to Canvas via the SIS Import API,
     * then polls until the import completes.
     * @param results - The sync results to import into Canvas.
     * @param options - Optional SIS import flags controlling batch mode, stickiness override, and term scoping.
     * @returns A list of SIS import errors reported by Canvas. An empty array indicates a clean import.
    */
    public async importToCanvas(results: syncResults, options?: sisImportOptions, onProgress?: ProgressCallback): Promise<sisImportError[]> {
        this.logger.debug(options, "Importing resources to Canvas...");
        // Disallow batch and filter scopes at the same time - potential to catastrophically destroy data.
        if (options?.batch && this.filter) throw Error("Unable to batch sync with filter enabled.");
        if (this.interactive && options?.batch) {
            this.logger.warn("Warning! Batch mode enabled. All data prior to this sync will be deleted.")
            if (!(await confirm("Confirm bulk conclusion?"))) throw Error("Batch sync aborted.");
        }
        this.stageToCanvas(results);
        this.logger.debug("Compressing resources into archive...");
        const archive = archiver('zip', { zlib: { level: 9 } });
        archive.on('error', e => { this.logger.error(e, "Archive error"); } );
        archive.on('warning', e => { this.logger.warn(e, "Archive warning"); } );
        const output = fs.createWriteStream(`${this.staging.toCanvas}/sis_import.zip`);
        archive.pipe(output);
        for (const resource of this.queue) {
            this.logger.debug({ resource }, `Compressing ${resource}.csv...`);
            archive.file(`${this.staging.toCanvas}/${resource}.csv`, { name: `${resource}.csv` });
        }
        await new Promise((resolve, reject) => {
            output.on("close", ()=>{ resolve(""); });
            output.on("error", reject);
            archive.on("error", reject);
            void archive.finalize();
        });
        this.logger.debug({ path: `${this.staging.toCanvas}/sis_import.zip` }, `Wrote archive to disk`);
        // Upload SIS data to API and track progress.
        const { multibar, tracker } = this.buildTracker();
        const attachment = await fs.openAsBlob(`${this.staging.toCanvas}/sis_import.zip`, { type: "application/zip" } );
        const form = new FormData();
        form.append("import_type", "instructure_csv");
        form.append("extension", "zip");
        if (options?.override) form.append("override_sis_stickiness", "true");
        if (options?.batch){
            form.append("batch_mode", "true");
            if (options.batch_term) form.append("batch_mode_term_id", options.batch_term);
        }
        form.append("attachment", attachment, "sis_import.zip");
        const { id, errors } = await this.request<sisImport>("post", "/sis_imports", { body: form, json: false });
        if (errors && errors.length>0){ multibar.stop(); throw Error(`Fatal import error: ${errors[0].message}`); }
        if (!id){ multibar.stop(); throw Error(`Fatal import error: No upload ID.`); }
        this.logger.debug({ importId: id }, "Upload success");
        const bar = multibar.create(100, 0, { name: "sis_import", id, failures: 0 });
        tracker.sis_import = { id, bar, progress: 0, failures: 0, requests: 0, complete: false };
        const uploadDetail = `Uploading ${this.queue.join(", ")}...`;
        const uploadProgress: ProgressCallback = (phase, progress) => onProgress?.(phase, progress, uploadDetail);
        await this.track(tracker, `/sis_imports`, undefined, uploadProgress);
        multibar.stop();
        const { sis_import_errors } = await this.request<{sis_import_errors: sisImportError[]}>("get", `/sis_imports/${String(id)}/errors`);
        if (sis_import_errors.length > 0) {
            // SIS Import contained errors.
            this.logger.warn({ importId: id, errorCount: sis_import_errors.length }, "Import was successful, but contained errors.");
            if (this.interactive && (await confirm("Preview first 10 error messages?"))) {
                for (const error of sis_import_errors.slice(0, 10)  ) this.logger.info({ file: error.file }, error.message);
            }
        } else { this.logger.info({ importId: id, errorCount: sis_import_errors.length }, "Import was successful."); }
        return sis_import_errors;
    }
    /**
     * Creates a timestamped zip archive of all staging data and logs for the current sync run.
     * @param importErrors - SIS import errors returned from {@link importToCanvas}.
    */
    public async backup(importErrors: sisImportError[]) {
        if (this.interactive && !(await confirm("Backup sync data?", { initial: true }))) return;
        this.logger.debug("Backing up sync into archive...");
        const archive = archiver('zip', { zlib: { level: 9 } });
        archive.on('error', e => { this.logger.error(e, "Archive error"); } );
        archive.on('warning', e => { this.logger.warn(e, "Archive warning"); } );
        const output = fs.createWriteStream(`${this.config.paths.backups}/${this.id}.zip`);
        archive.pipe(output);
        if (importErrors.length > 0) archive.append(JSON.stringify(importErrors, null, 4), { name: `sis_import_errors.txt` });
        archive.directory(this.staging.fromEdval, 'from-edval/');
        archive.append("", { name: "to-canvas/" });
        for (const resource of this.queue) {
            if (fs.existsSync(`${this.staging.toCanvas}/${resource}.csv`)) {
                archive.file(`${this.staging.toCanvas}/${resource}.csv`, { name: `to-canvas/${resource}.csv` });
            }
        }
        archive.file(`${this.config.paths.logs}/${this.id}.log`, { name: `${this.id}.log` });
        await new Promise((resolve, reject) => {
            output.on("close", ()=>{ resolve(""); });
            output.on("error", reject);
            archive.on("error", reject);
            void archive.finalize();
        });
        this.logger.debug({ path: `${this.config.paths.backups}/${this.id}.zip` }, `Wrote archive to disk`);
    }
    /**
     * Removes stale backup archives and log files based on the configured retention periods.
    */
    public cleanup() {
        this.logger.debug("Cleaning up...");
        if (this.config.cleanup.backups) {
            this.logger.debug("Removing old backups...");
            fs.readdirSync(this.config.paths.backups).forEach(file => {
                const stale = fs.statSync(`${this.config.paths.backups}/${file}`).mtimeMs < Date.now() - (this.config.cleanup.backups || 60) * (24 * 60 * 60 * 1000);
                if (!stale) return;
                fs.unlinkSync(`${this.config.paths.backups}/${file}`);
                this.logger.debug(`Removed ${this.config.paths.backups}/${file}.`);
            });
        }
        if (this.config.cleanup.logs) {
            this.logger.debug("Removing old logs...");
            fs.readdirSync(this.config.paths.logs).forEach(file => {
                const stale = fs.statSync(`${this.config.paths.logs}/${file}`).mtimeMs < Date.now() - (this.config.cleanup.logs || 5) * (24 * 60 * 60 * 1000);
                if (!stale) return;
                fs.unlinkSync(`${this.config.paths.logs}/${file}`);
                this.logger.debug(`Removed ${this.config.paths.logs}/${file}.`);
            });
        }
    }
}


/**
 * Check if CASES21 user is active
*/
function isActive(status: string) { return ["ACTV", "LVNG"].includes(status); }

function dateZ(d?: Date){ d = d || new Date(); return new Date(d.setMinutes(d.getMinutes() - d.getTimezoneOffset())); }

function filterUnknownKeys<T extends object>(source: DeepPartial<T>, template: T): DeepPartial<T> {
    const result: Record<string, unknown> = {};
    const sourceRecord = source as Record<string, unknown>;
    const templateRecord = template as Record<string, unknown>;
    for (const key in sourceRecord) {
        if (key in templateRecord) {
            const sourceValue = sourceRecord[key];
            const templateValue = templateRecord[key];
            if (isPlainObject(sourceValue) && isPlainObject(templateValue)) {
                result[key] = filterUnknownKeys(sourceValue, templateValue);
            } else {
                result[key] = sourceValue;
            }
        }
    }
    return result as DeepPartial<T>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function mergeKnownConfigKeys<T extends object>(target: T, source: DeepPartial<T>): T {
    return deepMerge(target, filterUnknownKeys(source, target));
}

function deepMergeInner(target: Record<string, unknown>, source: Record<string, unknown>): Record<string, unknown> {
  for (const key in source) {
    const srcVal = source[key];
    const tgtVal = target[key];
    if (
      typeof tgtVal === "object" &&
      tgtVal !== null &&
      typeof srcVal === "object" &&
      srcVal !== null &&
      !Array.isArray(srcVal)
    ) {
      target[key] = deepMergeInner(
        tgtVal as Record<string, unknown>,
        srcVal as Record<string, unknown>
      );
    } else if (srcVal !== undefined) {
      target[key] = srcVal;
    }
  }
  return target;
}

function deepMerge<T>(target: T, source: DeepPartial<T>): T {
  return deepMergeInner(
    target as Record<string, unknown>,
    source as Record<string, unknown>
  ) as T;
}


function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms) );
}

async function openCSV<k = object>(path: string): Promise<k[]> {
    return new Promise((resolve, reject) => {
        if (!fs.existsSync(path)) { reject(Error(`Failed to read ${path}. \n(If the file is on a share, try using path \\\\\\\\host\\\\file instead of \\\\host\\file)`)); return; }
        try {
            const file = fs.createReadStream(path);
            Papa.parse(file, {
                header: true,
                complete: (result: Papa.ParseResult<k>) => {
                    file.close();
                    resolve(result.data);
                },
                error: (reason?: unknown) => {
                    file.close();
                    const errorMessage = reason instanceof Error ? reason.message : String(reason);
                    reject(new Error(`Failed to parse CSV file: ${errorMessage}`));
                }
            });
        } catch (e) { reject(Error(e as string)); }
    });
}

Handlebars.registerHelper("find", function(haystack: string, needle: string) { return haystack.includes(needle) });
Handlebars.registerHelper( "iff", function ( this: unknown, v1: unknown, operator: string, v2: unknown, options: Handlebars.HelperOptions ) {
    switch (operator) {
      case "==": return v1 == v2 ? options.fn(this) : options.inverse(this);
      case "===": return v1 === v2 ? options.fn(this) : options.inverse(this);
      case "!=": return v1 != v2 ? options.fn(this) : options.inverse(this);
      case "!==": return v1 !== v2 ? options.fn(this) : options.inverse(this);
      case "<": return (v1 as number) < (v2 as number) ? options.fn(this) : options.inverse(this);
      case "<=": return (v1 as number) <= (v2 as number) ? options.fn(this) : options.inverse(this);
      case ">": return (v1 as number) > (v2 as number) ? options.fn(this) : options.inverse(this);
      case ">=": return (v1 as number) >= (v2 as number) ? options.fn(this) : options.inverse(this);
      case "&&": return v1 && v2 ? options.fn(this) : options.inverse(this);
      case "||": return v1 || v2 ? options.fn(this) : options.inverse(this);
      default: return options.inverse(this);
    }
  }
);

const compiler = Handlebars.compile;
Handlebars.compile = function(input: string, options?: CompileOptions) {
    return compiler(input, {...options, noEscape: true});
}

/**
 * Handlebars compile
 * @param {object} template Template object
 * @param {string} input String to parse with template
 * @param {string} input Default if input was empty
**/
function compile(template: object = {}, input: string='', def?: string) {
    if (!input) return def||'';
    return Handlebars.compile(input)(template);
}

export function renderTemplate(template: object = {}, input: string='', def?: string): string {
    return compile(template, input, def);
}

type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends object
    ? DeepPartial<T[P]>
    : T[P];
}

type HttpMethod = "get" | "post" | "put" | "delete" | "patch";
export type ProgressCallback = (phase: string, progress: number, detail?: string) => void;
interface EdvalToCanvasOptions extends Partial<EdvalToCanvasConfig> {
    debug?: boolean;
    interactive?: boolean;
}

interface fetchOptions extends Partial<RequestInit> {
    /** Are we sending a JSON request? Default true. */
    json?: object|boolean;
    /** Should we parse the response as JSON? Default true. */
    parseJson?: object|boolean;
    /** Overrides method URL string */
    url?: string;
}

interface tracker { [x: string]: {id: number, bar: cliProgress.SingleBar, progress: number, failures: number, requests: number, complete: boolean } }


export type canvasResource = "users" | "courses" | "sections" | "enrollments";
//type canvasQueue = (canvasResource)[];
type EdvalToCanvasCache<A> = {
    [name in canvasResource]?: A[];
};

/** Represents a generated timetable template entry used during timetable construction. Contains contextual information about rotation, year level, and optional course/section metadata. */
interface template {
    /** Rotation number within the timetable cycle. */
    rotation: number;
    /** Numeric year level (e.g. 7, 8, 9). */
    year_number: number;
    /** Final digit of the year level, often used for grouping or display logic. */
    year_digit: number;
    /** Unique identifier of the associated course, if applicable. */
    course_id?: string;
    /** Short display name for the course. */
    course_short_name?: string;
    /** Full descriptive name of the course. */
    course_long_name?: string;
    /** Unique identifier of the associated section. */
    section_id?: string;
    /** Human-readable section name. */
    section_name?: string;
}


/** Represents a section record from the Edval timetable system. Includes subject metadata, membership, teacher assignment, and scheduled lessons. */
export interface EdvalSection {
    /** Year level associated with the section. */
    year: string;
    /** Section code identifier. */
    code: string;
    /** List of student identifiers belonging to the section. */
    membership?: string[];
    /** Subject name or subject code. */
    subject: string;
    /** Course name or course code. */
    course: string;
    /** Unique class identifier used by Edval. */
    classId: string;
    /** Type of class (e.g. class, tutorial, lab). */
    classtype: string;
    /** Bitmask indicating the rotations in which the class occurs. */
    rotationBits: number;
    /** Identifier of the teacher assigned to the section. */
    teacher: string;
    /** Scheduled lessons for the section. */
    lessons: {
        /** Day of the timetable cycle. */
        day: number;
        /** Year level associated with the lesson instance. */
        year: string;
        /** Period identifier within the day. */
        period: string;
        /** Class identifier associated with the lesson. */
        class: string;
        /** Teacher assigned to the lesson. */
        teacher: string;
        /** Room in which the lesson occurs. */
        room: string;
    }[];
}

/** Represents the current Edval timetable export. Contains the active rotation and the list of timetable sections. */
export interface timetable {
    /** The currently active timetable rotation. */
    CurrentRotation: number;
    /** List of timetable sections included in the export. */
    timetable: EdvalSection[];
}

/** Represents a student record sourced from the CASES21 system. */
export interface CASES_student {
    /** Unique CASES21 student key. */
    STKEY: string;
    /** Student email address. */
    E_MAIL: string;
    /** Entry date of the student into the school. */
    ENTRY: string;
    /** Current student status (e.g. ACTV, LEFT). */
    STATUS: string;
    /** Legal first name. */
    FIRST_NAME: string;
    /** Preferred first name used for display. */
    PREF_NAME: string;
    /** Student surname. */
    SURNAME: string;
    /** Exit date if the student has left the school. */
    EXIT_DATE: string;
}

/** Represents a staff record sourced from the CASES21 system. */
export interface CASES_staff {
    /** Unique CASES21 staff key. */
    SFKEY: string;
    /** Staff email address. */
    E_MAIL: string;
    /** Payroll record number. */
    PAYROLL_REC_NO: string;
    /** Current staff status (e.g. ACTV, LEFT). */
    STAFF_STATUS: string;
    /** Legal first name. */
    FIRST_NAME: string;
    /** Preferred first name used for display. */
    PREF_NAME: string;
    /** Staff surname. */
    SURNAME: string;
    /** Employment start date. */
    START: string;
    /** Employment finish date, if applicable. */
    FINISH: string;
}

/** Represents an academic term in the Canvas LMS. */
export interface term {
    /** Unique identifier of the term. */
    id: number;
    /** Human-readable name of the term. */
    name: string;
    /** ISO timestamp for when the term begins. */
    start_at: string;
    /** ISO timestamp for when the term ends. */
    end_at: string;
    /** ISO timestamp for when the term record was created. */
    created_at: string;
    /** Workflow state of the term (e.g. active, deleted). */
    workflow_state: string;
    /** Associated grading period group identifier. */
    grading_period_group_id: null;
    /** SIS identifier for the term. */
    sis_term_id: string;
    /** SIS import identifier if created via import. */
    sis_import_id: null;
}

/** Represents a Canvas SIS import job and its progress. */
export interface sisImport {
    /** Unique identifier of the SIS import. */
    id: number;
    /** Display name of the import job. */
    name: string;
    /** Import progress as a percentage (0–100). */
    progress: number;
    /** Current status of the import (e.g. initializing, importing, completed). */
    status: string;
    /** Optional attachment containing the uploaded import file. */
    attachment?: {
        /** Direct URL to the uploaded file. */
        url: string;
    };
    errors?: { message: string, error_code: string }[];
}

/** Represents a user record for SIS import into Canvas. */
export interface user {
    /** Unique user identifier. */
    user_id: string;
    /** Login identifier used for authentication. */
    login_id: string;
    /** User's first name. */
    first_name: string;
    /** User's last name. */
    last_name: string;
    /** Full name of the user (optional convenience field). */
    full_name?: string;
    /** Email address associated with the user. */
    email: string;
    /** Current account status. */
    status: string;
    /** External integration identifier (e.g. CASES key). */
    integration_id: string;
    /** Declared user type (e.g. student, teacher). */
    declared_user_type: string;
}

/** Represents a Canvas course record for SIS import. */
export interface course {
    /** Unique course identifier. */
    course_id: string;
    /** Short display name of the course. */
    short_name: string;
    /** Full descriptive name of the course. */
    long_name: string;
    /** Course status (e.g. active, deleted). */
    status: string;
    /** Canvas account identifier the course belongs to. */
    account_id: string;
    /** Academic term identifier the course belongs to. */
    term_id: string;
}

/** Represents a Canvas course section. */
export interface section {
    /** Unique section identifier. */
    section_id: string;
    /** Identifier of the course the section belongs to. */
    course_id: string;
    /** Human-readable section name. */
    name: string;
    /** Section status (e.g. active, deleted). */
    status: string;
    /** Section start date (ISO format). */
    start_date: string;
    /** Section end date (ISO format). */
    end_date: string;
}

/** Represents a Canvas enrollment linking a user to a course section. */
export interface enrollment {
    /** Identifier of the course. */
    course_id: string;
    /** Identifier of the enrolled user. */
    user_id: string;
    /** Enrollment role (e.g. student, teacher). */
    role: string;
    /** Section identifier within the course. */
    section_id: string;
    /** Enrollment status (e.g. active, deleted). */
    status: string;
    /** Whether the user should receive enrollment notifications. */
    notify: string;
}

/** Canvas SIS API import options. */
export interface sisImportOptions {
    /** Deletes all existing data on Canvas that is not present in this sync. */
    batch?: boolean;
    /** Overrides any existing data on Canvas that is set to sticky via UI changes. */
    override?: boolean;
    /** If running a batch sync, limits deletions to only this term. */
    batch_term?: string;
}

/** Represents a Canvas SIS import error. */
export interface sisImportError {
    /** Import job ID. */
    sis_import_id: number;
    /** Name of the imported CSV file. */
    file: string;
    /** Contains the error message. */
    message: string;
    /** Contains data from row with error. */
    row_info: string;
    /** Identifies row number of the error. */
    row: number;
}

/** Aggregated result set produced by the SIS synchronization process. */
export interface syncResults {
    /** Users to sync. */
    users: user[];
    /** Courses to sync. */
    courses: course[];
    /** Sections to sync. */
    sections: section[];
    /** Enrollments to sync. */
    enrollments: enrollment[];
}
