# Agent instructions

## Purpose

This project is an OpenCode Desktop V2 plugin for seeing running background jobs across sessions, including sessions whose tabs are closed. The intended audience needs a global view, not merely the current session's activity.

The plugin uses the desktop app's own server only; remote servers and operating-system processes not registered as OpenCode jobs are outside its scope. Do not claim that all OS subprocesses are shown.

## Project map

- `src/gui.tsx`: SolidJS desktop UI, plugin registration, translations, polling, and session-title lookup.
- `src/jobs.ts`: pure job display helpers.
- `src/jobs.test.ts`: Bun tests for the helpers.
- `vite.config.ts`: official OpenCode GUI plugin build preset.
- `dist/gui-experimental.cjs`: generated desktop plugin bundle; do not edit by hand.

The plugin targets `@opencode/plugin` 2.4.3. Its GUI SDK and the job API are experimental. Consult the current [GUI plugin documentation](https://opencode.ai/docs/build/plugins/gui/) and installed dependency types before changing host integrations. Keep the `./gui-experimental` export and the single CommonJS bundle compatible with the desktop host.

## Development and verification

```sh
bun install
bun run typecheck
bun test
bun run build
```

`typecheck` excludes `*.test.ts`; run `bun test` separately. A successful build or an active server-side plugin registration does **not** establish that the desktop UI works. For UI changes, test in OpenCode Desktop when possible: check the titlebar button and command, the jobs page, closed-session jobs, refresh, loading, empty and error states, and light/dark themes. Explicitly report any checks not performed.

## Implementation guidelines

- Keep the cross-session view independent of open desktop tabs. Use the host client/job API rather than relying on `ctx.sessions.list()`, which lists open tabs.
- Preserve read-only behavior unless the user requests actions such as cancelling jobs. Any destructive action must require clear user confirmation.
- Treat command lines, session titles, output, and paths as potentially sensitive. Avoid logging, persisting, or sending them to external services.
- Clean up timers and subscriptions, avoid overlapping requests, and handle server disconnection and missing session metadata.
- Keep Korean and English UI strings in sync. Use the host's components and theme tokens where practical; ensure keyboard accessibility and readable error/empty states.
- Add focused tests for changed logic and update `README.md` when setup, behavior, or limitations change.

## User configuration

Do not install, enable, disable, or change global OpenCode configuration, desktop settings, existing processes, or unrelated projects without asking the user immediately before the change. Preserve existing configuration and user data. Building the project does not require changing global settings.
