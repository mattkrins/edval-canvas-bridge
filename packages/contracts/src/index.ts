// Shared API contracts: DTOs, enums, request/response shapes only — no business logic.

/**
 * Configuration variables used by EdvalToCanvas.  
 * Can be configured via the JSON configuration file, or via the Class options parameter.  
 * You can generate a config file with their default values via the CLI `output-config` command.
*/
export interface EdvalToCanvasConfig {
    /** Year for templating  
     * **Default:** *Current Year*  
     * **Example**: `2025`
     * Leave blank to infer from timetable.*/
    year?: number
    canvas: {
        /** URL of Canvas endpoint, including account number.  
         * **Example**: `https://domain.instructure.com/api/v1/accounts/1` */
        endpoint: string;
        /** Key/Bearer token for Canvas API, must have SIS import/export permissions.  
         * You can generate a token via **Account > Profile > Settings > New Access Token** */
        token: string;
    }
    paths: {
        /** Location of the EdvalToCanvas JSON configuration file.  
         * **Default:** `./.config` */
        config: string;
        /** Location used to store sync backups.  
         * **Default:** `./backups/` */
        backups: string;
        /** Location of execution logs.  
         * **Default:** `./logs/` */
        logs: string;
        /** Location used as a working directory and cache to copy files to and from other locations.  
         * **Default:** `./staging/` */
        staging: string;
        /** Location of CASES21 EduHUB student export in csv format.  
         * **Default:** `./input/ST_8827.csv` */
        ST_8827: string;
        /** Location of CASES21 EduHUB staff export in csv format.  
         * **Default:** `./input/SF_8827.csv` */
        SF_8827: string;
        /** Location of Edval timetable exported in JSON format.  
         * **Default:** `./input/timetable.json`
        */
        edvalJson: string;
    }
    /** Handlebars.js Templates */
    template: {
        /** The SIS ID and name used to retrieve and generate the base term / year.  
         * **Default**: `{{year_number}}`  
         * **Example**: `2025`*/
        term_id: string;
        /** The SIS ID and name used to retrieve and generate child terms / rotations / semesters.  
         * **Default**: `{{year_number}} Semester {{rotation}}`  
         * **Example**: `2025 Semester 1`*/
        rotation_id: string;
        /** The SIS ID used to identify and generate courses / subjects.  
         * **Default**: `{{#if (find course "_") }}{{course}}{{else}}{{course}}_{{year_digit}}{{/if}}`  
         * **Example**: `MATH_25`*/
        course_id: string;
        /** The short / simple name used to identify a course / subject.  
         * **Default**: `{{#if subject}}{{subject}}{{else}}{{course_id}}{{/if}}`  
         * **Example**: `Mathematics` **or** `MATH_25`*/
        course_short_name: string;
        /** The standard name used to identify a course / subject.  
         * **Default**: `{{subject}} ({{course_id}})`  
         * **Example**: `Mathematics (MATH_25)`*/
        course_long_name: string;
        /** The SIS ID used to identify and generate course sections / classes.  
         * **Default**: `{{code}}`  
         * **Example**: `10MATH_25.A`*/
        section_id: string;
        /** The standard name used to identify a section / class.  
         * **Default**: `{{#if rotationBits}}{{code}} (Semester {{rotationBits}}){{else}}{{code}}{{/if}}`  
         * **Example**: `10MATH_25.A` **or** `10MATH_25.A` (Semester 1) */
        section_name: string;
    }
    /** Handlebars.js Logic Evaluations */
    ignore: {
        /** Set to **true** to ignore section / class start and finish dates.  
         * By Default, section start / finish dates will be read from the term start / finish dates.
         * **Default**: false
         * */
        section_dates: boolean;
        /** Set to **true** to ignore users with start dates outside the current year.  
         * For example, this would prevent year 7 students from being created before the new year begins, even if they are active on CASES.  
         * **Default**: false
         * */
        next_year: boolean;
        /** Array of **staff** template logic expressions which will be ignored.  
         * To ignore a staff, return **true** in the template.  
         * **Example**: `{{#iff SFKEY "==" "ABC"}}true{{/iff}}`  
         * *Ignores the staff with a CASES ID of ABC.* */
        staff: (string)[];
        /** Array of **student** template logic expressions which will be ignored.  
         * To ignore a student, return **true** in the template.  
         * **Example**: `{{#if (find E_MAIL "@gmail") }}true{{/if}}`  
         * *Ignores any student using a gmail address.* */
        students: (string)[];
        /** Array of **course** template logic expressions which will be ignored.  
         * To ignore a course, return **true** in the template.  
         * **Example**: `{{#iff course_id "==" "MATH_25"}}true{{/iff}}`  
         * *Ignores any course which has a SIS ID of MATH_25.* */
        courses: (string)[];
        /** Array of **section** template logic expressions which will be ignored.  
         * To ignore a section, return **true** in the template.  
         * **Example**: `{{#if (find section_name "math") }}true{{/if}}`  
         * *Ignores any section which has math in its name.* */
        sections: (string)[];
    }
    autoenroll: {
        /** Array of course SIS IDs which all staff will be automatically enrolled into.  
         * **Example**: `STAFF_INDUCTION` */
        staff: string[];
        /** Array of course SIS IDs which all students will be automatically enrolled into.  
         * **Example**: `STUDENT_INDUCTION` */
        students: string[];
    }
    cleanup: {
        /** Number of days to keep logs for. Leave blank to always keep logs.
         * **Default**: 5 */
        logs?: number,
        /** Number of days to keep backups for. Leave blank to always keep backups.
         * **Default**: 5 */
        backups?: number,
    }
    schedule?: {
        /** Cron expression for automatic sync scheduling.
         * **Example**: `"0 6 * * *"` (daily at 6am)
         * Leave undefined to disable scheduled syncs. */
        cron?: string;
        /** Skip the scheduled sync if none of the source files have changed since the last sync.
         * **Default**: true */
        skipUnchanged?: boolean;
        /** When true, monitor the input files (ST_8827, SF_8827, edvalJson) and trigger a sync
         * automatically when any of them change on disk. Independent of the cron schedule.
         * Polls every 30s, requires 2 minutes of mtime stability before firing, and enforces
         * a 5-minute cooldown between triggered syncs.
         * **Default**: false */
        watchInputFiles?: boolean;
    }
}