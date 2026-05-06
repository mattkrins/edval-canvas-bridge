# Edval Canvas Bridge

![Edval Canvas Bridge Logo](https://raw.githubusercontent.com/mattkrins/edval-canvas-bridge/refs/heads/main/packages/gui/public/logo.png)

Edval Canvas Bridge is a TypeScript monorepo for synchronising school timetable and identity data into Canvas SIS imports in a controlled, repeatable way.

It reads Edval timetable JSON exports and CASES21 CSV exports, transforms them into Canvas-compatible SIS CSV files, and supports both direct CLI execution and a browser-based admin workflow for previewing, confirming, scheduling, and reviewing synchronisations.

## Security Notice And Disclaimer

This project is intended for trusted local or internal network use only. It should not be exposed directly to the public internet.

The GUI and API services are not hardened as internet-facing services, and this project has not undergone a formal security review, penetration test, or comprehensive security hardening. It may handle sensitive school data, identity data, Canvas access tokens, SIS import data, logs, backups, and configuration secrets.

If remote access is required, it must be protected by appropriate network and access controls such as VPN access, firewall rules, reverse proxy authentication, TLS, and organisation-approved security controls.

Use this project at your own risk. The author and maintainer assume no responsibility or liability for any use, misuse, data loss, security incident, unintended Canvas changes, operational impact, or other consequences arising from use of this project.

Operators are responsible for securing the host, configuration files, logs, backups, secrets, and any network exposure.

## What It Does

- Imports Edval timetable JSON plus CASES21 student and staff CSV files
- Generates Canvas SIS resources for users, courses, sections, and enrollments
- Uploads SIS imports to Canvas in dependency-safe order
- Supports preview-before-upload review flows
- Exposes a Fastify sync service for health, sync, status, confirm, cancel, reload, and log access
- Includes a React + Mantine admin GUI for configuration, sync operations, logs, setup, and user management
- Supports scheduled runs, file-watching auto-sync, skip-unchanged behaviour, backups, cleanup, and staged working directories

## Monorepo Layout

```text
packages/
  cli/        CLI entrypoint and Fastify sync service
  contracts/  Shared config and API/data contracts
  gui/        React admin UI + GUI-side Fastify auth/settings server
  sync/       Core transformation, diff, import, backup, and cleanup logic
  utils/      Shared prompts and helper utilities
```

## Architecture

```text
Edval JSON + CASES21 CSV
        ->
Sync Engine
        ->
Canvas SIS CSV + SIS Import
        ->
CLI / Sync Service
        ->
Browser Admin GUI
```

The sync engine is reusable across both the terminal workflow and the browser-based workflow. The GUI talks to the sync service over HTTP instead of embedding the import pipeline directly into the UI process.

## Key Design Choices

### Preview Before Upload

The project is built around a safer preview-and-confirm flow. A sync can be run in preview mode first, diffs can be reviewed, and the upload only proceeds after operator confirmation.

### Configuration-Driven Transformation

Canvas naming and matching rules are not hardcoded. Handlebars templates and ignore expressions let schools adapt SIS IDs, names, term structures, and exclusion rules without rewriting the sync engine.

### Operational, Not One-Off

This is structured as an operational tool rather than a single script. Logs, backups, staging folders, scheduled runs, cleanup policies, authentication, and review workflows are first-class parts of the system.

## Requirements

- Node.js
- npm
- Access to Canvas with a token that can perform SIS import/export operations
- Source data exports:
  - Edval timetable JSON
  - CASES21 student CSV
  - CASES21 staff CSV

## Installation

```bash
npm install
```

## Windows Services

If you want to run both the CLI sync API and the GUI server as Windows services:

1. Place `WinSW-x64.exe` at `deploy/windows/bin/WinSW-x64.exe`
2. Run:

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\windows\install.ps1
```

The installer will:

- install npm dependencies
- build the CLI and GUI production assets
- ask for a config file path, then create or update that file
- install two WinSW-backed services
- start the sync API on `http://localhost:3827`
- start the GUI on `http://localhost:3822`

To remove the services later, run:

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\windows\uninstall.ps1
```

The services use the current clone path, and the installer bakes the chosen config path into both service definitions, so if you move the repo or the config file you should rerun the installer.

## Quick Start

### 1. Generate a Config File

After building, generate a starter config:

```bash
npm run build
node packages/cli/dist/index.js output-config --config .config
```

Update the generated file with your Canvas endpoint/token, input file paths, templates, and operational settings.

### 2. Run the Sync Service

```bash
node packages/cli/dist/index.js serve --config .config --port 3827
```

This starts the Fastify sync service used by both the CLI automation flow and the GUI.

### 3. Run the Admin GUI

```bash
npm run dev -w packages/gui
```

In development, this starts:

- Vite client dev server on `http://localhost:5173`
- GUI Fastify server on `http://localhost:3822`

The GUI proxies `/api` calls through the GUI server, which by default talks to the sync service at `http://localhost:3827`.

### 4. Complete First-Run Setup

On first launch, create the initial admin account in the GUI. After login, set the config file path so the GUI can load and edit the sync configuration on disk.

## Development

Run the full local stack:

```bash
npm run dev
```

This starts:

- `packages/cli` in dev service mode
- `packages/gui` in dev mode

Other useful workspace commands:

```bash
npm run build
npm run typecheck
npm run lint
npm run clean
```

## CLI Usage

The CLI currently exposes three main commands.

### Output a Default Config

```bash
node packages/cli/dist/index.js output-config --config .config
```

Useful options:

- `--force` overwrite an existing config file
- `--update` repair an older or partial config by restoring missing/default fields

### Run a Sync

```bash
node packages/cli/dist/index.js sync --config .config --all
```

Resource flags:

- `--all`
- `--users`
- `--courses`
- `--sections`
- `--enrollments`

Operational flags:

- `--interactive` run preview + confirmation prompts in the terminal
- `--conclude` conclude enrollments and courses
- `--batch` delete Canvas data that is not present in the current sync
- `--override` overwrite sticky UI-managed Canvas values
- `--batch_term <term_id>` limit batch deletions to a term

### Run the Sync API Service

```bash
node packages/cli/dist/index.js serve --config .config --port 3827
```

## Sync Service API

The CLI service exposes endpoints including:

- `GET /health`
- `GET /sync/status`
- `POST /sync`
- `POST /sync/confirm`
- `POST /sync/cancel`
- `POST /config/reload`
- `GET /logs`
- `GET /logs/:id`

The `POST /sync` endpoint supports preview mode, filters, batch options, and resource scoping. The GUI uses this preview-first workflow by default.

## GUI Features

The admin application includes:

- first-run setup for the initial admin user
- login/logout with JWT cookie auth
- role-based access for admin and standard users
- config path management
- config editing for Canvas settings, templates, ignore rules, scheduling, cleanup, and file paths
- sync execution with preview/confirm/cancel flow
- service health and live sync status visibility
- log browsing
- user management for admins

## Configuration Overview

The config shape is shared in `packages/contracts` and includes these top-level sections:

- `canvas`: Canvas API endpoint and bearer token
- `paths`: config path, logs, staging, backups, and source file locations
- `template`: Handlebars templates for term, course, and section IDs/names
- `ignore`: ignore rules for staff, students, courses, sections, and date handling
- `autoenroll`: course SIS IDs to auto-enrol staff or students into
- `cleanup`: retention windows for logs and backups
- `schedule`: cron expression, `skipUnchanged` behaviour, and `watchInputFiles` auto-trigger

Default source-path expectations are:

- `./input/ST_8827.csv`
- `./input/SF_8827.csv`
- `./input/timetable.json`

Default operational folders are:

- `./logs/`
- `./staging/`
- `./backups/`

## Scheduling and Safety

The service offers two complementary auto-sync mechanisms in `config.schedule`:

### `cron` — time-based scheduling

Scheduled syncs are driven by a cron expression. When `schedule.skipUnchanged` is enabled (the default), the service records source file mtimes in `.sync-state.json` under the staging directory and skips scheduled runs when inputs have not changed.

### `watchInputFiles` — change-based scheduling

When `schedule.watchInputFiles` is enabled, the sync service polls the three input files (`ST_8827`, `SF_8827`, `edvalJson`) every 30 seconds and automatically triggers a full sync when a change is detected. The watcher is independent of the cron schedule — both can run together.

Designed for slow / multi-minute writes from network shares, the watcher applies these gates before firing:

- **Stability window (2 min):** mtimes must remain unchanged for 2 minutes before a trigger fires. While a file is still being written, the watcher resets the stability timer on every poll, so it never triggers mid-write.
- **Cooldown (5 min):** at least 5 minutes must elapse between watcher-triggered syncs.
- **Concurrency guard:** if a manual or cron-scheduled sync is already in progress, the watcher skips and retries on the next poll.
- **Crash isolation:** every poll cycle is wrapped in nested try/catch — a flaky file path or unstable share never crashes the server.

Watcher state is exposed via `GET /sync/status` under a `watcher` sub-object (`active`, `lastDetectAt`, `lastTriggerAt`, `lastSkipAt`, `lastSkipReason`, `lastErrorAt`, `lastErrorMessage`). The GUI shows this on the sync status panel so you can see why the watcher last fired or skipped.

Both settings are toggleable from the GUI Config → Schedule page.

### Operational features

The sync process also supports:

- staged working directories
- backup archives after imports
- log retention cleanup
- backup retention cleanup

## Environment Variables

The repo currently honours a few runtime environment variables:

- `JWT_SECRET`: secret used by the GUI auth server
- `PORT`: GUI server port, default `3822`
- `DB_PATH`: SQLite database path for GUI settings/users, default `./data/app.db`
- `SYNC_CONFIG_PATH`: default config path for the sync service when not supplied explicitly
- `CANVAS_SIS_TOKEN`: fallback Canvas token used in generated/default config
- `LOG_LEVEL`: pino logger level

`JWT_SECRET` should always be set in production.

## Package Notes

### `packages/sync`

Owns the transformation pipeline, Canvas export/import logic, diff generation, backups, and cleanup.

### `packages/cli`

Provides terminal administration commands and the Fastify sync service used by the GUI.

### `packages/gui`

Hosts both the React admin client and a separate Fastify server for auth, config-path storage, user management, and proxying requests to the sync service.

### `packages/contracts`

Defines shared TypeScript contracts for config and request/response shapes.

### `packages/utils`

Contains shared prompt and helper behaviour used by the CLI and sync workflow.

## Operational Model

The intended operator flow is:

1. Export fresh Edval and CASES21 data
2. Run a preview sync
3. Review diffs and record previews
4. Confirm or cancel the upload
5. Let backups, logs, and scheduling support day-to-day operations

That combination of automation plus human review is the core of the project.
