import * as fs from 'fs';
import type { EdvalToCanvasConfig } from '@mattkrins/edval-canvas-contracts';
import { confirm, prompt } from '@mattkrins/edval-canvas-utils';
import { EdvalToCanvas, canvasResource } from '@mattkrins/edval-canvas-sync';
import { Command } from '@commander-js/extra-typings';
import pino from 'pino';
import pretty from 'pino-pretty';
import { startServer } from './server';

const program = new Command();
program.name('edval-canvas-sync').description('CLI for syncing edval to canvas').version('0.0.1')
program.addHelpText('after', `

Global Options:
-d, --debug [Enable debugging]
`);

program.command('output-config').description('Outputs a default config file')
.option('-d, --debug', 'Enable debugging', false)
.option('--config <path>', 'Specify the config file', ".config")
.option('--force', 'Overwrites existing config file', false)
.option('--update', 'Fixes broken config files by removing invalid fields and adding missing ones', false)
.action(async (options) => {
    let close = async () => {};
    try {
        const client = new EdvalToCanvas();
        close = client.closeLogger;
        client.logger.debug({ options }, "Outputting config file...");
        if ( (!options.force && !options.update) && fs.existsSync(options.config)){
            client.logger.error({path: options.config}, "Config file exists.");
            await handleError("Config file exists.\n--force to overwrite.\n--update to fix a broken config.", options.debug, close); return;
        }
        if (options.update) {
            if (!fs.existsSync(options.config)) { await handleError("Config file was not found.", options.debug, close); return; }
            const configFile = fs.readFileSync(options.config, 'utf8');
            const config = JSON.parse(configFile) as EdvalToCanvasConfig;
            const output: Partial<EdvalToCanvasConfig> = {};
            for (const k of Object.keys(client.defaultConfig)) {
                const key = k as keyof EdvalToCanvasConfig;
                (output[key] as unknown) = (key in config) ? config[key] : client.defaultConfig[key];
            }
            fs.writeFileSync(options.config, JSON.stringify(output, null, 4));
            client.logger.debug({ config: options.config }, "Wrote to disk.");
            return;
        }
        fs.writeFileSync(options.config, JSON.stringify(client.defaultConfig, null, 4));
    } catch (error) { return handleError(error, options.debug, close); }
});

program.command('sync').description('Sync Edval Timetable to Canvas')
.option('-d, --debug', 'Enable debugging', false)
.option('-i, --interactive', 'Run in interactive mode', false)
.option('--config <path>', 'Specify the config file', ".config")
.option('--all', 'Include users, courses, sections and enrollments', false)
.option('--users', 'Include users', false)
.option('--courses', 'Include courses', false)
.option('--sections', 'Include sections', false)
.option('--enrollments', 'Include enrollments', false)
.option('--conclude', 'Conclude enrollments and courses', false)
.option('--batch', 'Deletes all existing data on Canvas that is not present in this sync', false)
.option('--override', 'Overrides any existing data on Canvas that is set to sticky via UI changes', false)
.option('--batch_term <term_id>', 'If running a batch sync, limits deletions to only this term')
.action(async (options) => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    let close = async (_error?: string) => {};
    try {
        const i = options.interactive;
        const { all, users, courses, sections, enrollments, conclude, batch, override, batch_term, ...rest } = options;
        let enabledResources = Object.entries({ users, courses, sections, enrollments }).filter(([, value]) => value).map(([key]) => key);
        if (all) enabledResources = ["users", "courses", "sections", "enrollments"];
        if (enabledResources.length <= 0) {
            if (!i) throw Error("At least once resource must be selected.");
            const value = await prompt<string[]>({
            type: 'multiselect',
            message: 'Select resources to include',
            min: 1,
            choices: [
                { title: 'Users', value: 'users' },
                { title: 'Courses', value: 'courses' },
                { title: 'Sections', value: 'sections' },
                { title: 'Enrollments', value: 'enrollments' }
            ],
            hint: '- Space to select. Return to submit\n'
            });
            enabledResources = value;
            if (enabledResources.length <= 0) throw Error("At least once resource must be selected.");
        }
        const config = await loadConfig(rest);
        const client = new EdvalToCanvas(config);
        close = client.closeLogger;
        client.logger.info("Beginning Edval to Canvas Sync...");
        if (options.interactive) client.logger.info("Running in interactive mode.");
        if (options.debug) client.logger.info("Running in debug mode.");
        const results = await client.sync(enabledResources as canvasResource[], conclude);
        if (i) await client.diff(results);
        if (i && !(await confirm("Confirm changes?"))) { client.logger.info("Exiting..."); await close(); return; }
        const errors = await client.importToCanvas(results, { batch, override, batch_term });
        await client.backup(errors);
        client.cleanup();
    } catch (error) { await close(String(error)); return handleError(error, options.debug, close); }
    await close();
});


async function loadConfig(options:
    { debug?: boolean, config: string } =
    { debug: false, config: ".config" }): Promise<EdvalToCanvasConfig> {
    if (!fs.existsSync(options.config)){ await handleError("Config file was not found.", options.debug); throw(Error("Config file was not found.")) }
    try {
        const configFile = fs.readFileSync(options.config, 'utf8');
        const config = JSON.parse(configFile) as EdvalToCanvasConfig;
        return { ...options, ...config};
    } catch (error) { await handleError("Config file was not found.", options.debug); throw(Error(error as string, { cause: error })) }
}

program.command('serve').description('Start a Fastify server with sync API routes')
.option('-p, --port <number>', 'Port to listen on', '3827')
.option('-d, --debug', 'Enable debugging', false)
.option('--config <path>', 'Specify the config file', ".config")
.action(async (options) => {
    try {
        const port = parseInt(options.port);
        if (isNaN(port) || port < 1 || port > 65535) {
            throw new Error("Port must be a number between 1 and 65535");
        }
        await startServer({ port, config: options.config, debug: options.debug });
    } catch (error) {
        return handleError(error, options.debug);
    }
});

program.showHelpAfterError('(add --help for additional information)');
program.parse(process.argv);

if (!process.argv.slice(2).length) { program.outputHelp(); }


/**
 * Handles fatal errors and exits gracefully.
 * @param {unknown} error - Error instance
 * @param {boolean} verbose - Print verbose logs
 * @returns {void}
*/
// eslint-disable-next-line @typescript-eslint/no-unused-vars
async function handleError(error: unknown, _verbose: boolean = false, close?: (_error?: string) => Promise<void>): Promise<void> {
  const errorMessage = error instanceof Error ? error.message : String(error);
  pino({ level: 'info' }, pretty({ colorize: true, sync: true, destination: process.stderr })).error({ err: error }, `✗ Error: ${errorMessage}`);
  if (close) await close();
  process.exit(1);
}
