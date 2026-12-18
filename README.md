# OpenCode Background Jobs

[![npm version](https://img.shields.io/npm/v/opencode-background-jobs?label=npm&logo=npm)](https://www.npmjs.com/package/opencode-background-jobs)

An experimental OpenCode Desktop plugin for viewing running background jobs across sessions, including sessions whose tabs are closed.

## Demo

Captured with the previous Desktop 2.4.3 UI using sample projects and sessions. The native 2.6.3 dialog looks different.

### Browse jobs and follow shell output

![Open the Background jobs dialog, browse jobs grouped by project, and watch shell output update before returning to the list.](docs/demo.gif)

### Stop a background job

![Open the Stop confirmation, choose Stop job only, and see the stopped job disappear from the list.](docs/demo-stop.gif)

## Install

Version 0.2.0 targets OpenCode Desktop 2.6.3 (GUI contract 1.21). If you're still using Desktop 2.4.3, pin `opencode-background-jobs@0.1.1`.

```sh
opencode plugin add opencode-background-jobs
```

You can also add `"opencode-background-jobs"` to the global `plugins` list in `~/.config/opencode/opencode.jsonc`.

## Development

Requires OpenCode Desktop 2.6.3 and Bun.

```sh
bun install
bun run typecheck
bun test
bun run build
```

The build writes `dist/opencode-background-jobs/plugin.toml`, a CommonJS `init.js` bundle, and English and Korean catalogs. To load a development checkout, add its absolute directory to the global `plugins` list instead of the npm package name. If already registered, keep the existing entry and reload the plugin after building. The generated `dist/opencode-background-jobs` folder can also be loaded directly as a local plugin.

Under **Settings → Extensions → Plugins**, approve **Background Jobs** when prompted. The `server-write` capability allows the two confirmed stop actions. Desktop may ask for approval again after a rebuild.

## Usage

Open **Background jobs** from the Desktop title bar or **Open background jobs** from the command palette. Running jobs are grouped by project, including jobs in different worktrees of the same project. Standalone sessions are grouped by working folder. Select a session to switch to its tab or open it if it was closed.

Elapsed time updates every second. The list shows a one-line shell command preview. **View output** shows the full command and up to 32 KiB of recent captured output in the same dialog, refreshed every two seconds while visible. **Back to jobs** returns to the list. For subagent jobs, **Open agent session** opens the child conversation.

**Stop** offers two choices: **Stop job only** cancels the selected job. **Stop job and agent** cancels the job and then interrupts the owning session's agent, including a turn started by the cancellation notice. Both preserve the session and its history.

The view reads the desktop application's own server. Jobs from other connected servers and OS processes that aren't registered OpenCode jobs are not included. The OpenCode GUI plugin API and job API are experimental.

## Release

Set the intended stable `x.y.z` version in `package.json`. With dependencies installed and an npm account signed in:

```sh
bun run release            # Check version and login, run tests, build, and dry-run
bun run release --publish  # Run the same checks, then publish to npm as latest
```

The script rejects an already-published or older version and never bumps the version itself. It uses Bun for tests and builds, and the npm CLI to check the registry and credentials, pack, and publish. npm may still ask for two-factor approval when publishing.

For a future GitHub Actions release job, use a GitHub-hosted runner with Bun, Node 22.14+, npm 11.5.1+, and `id-token: write`. Configure the repository URL in `package.json` and authorize the workflow for `npm publish` in [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/). Run `bun install --frozen-lockfile` followed by `bun run release --publish`. If it runs from a tag, the tag must match `v` plus the package version. The script detects GitHub OIDC availability; npm checks the workflow's publishing permission when it publishes.
