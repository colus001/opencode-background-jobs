import { expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { fileURLToPath } from "node:url"

const script = fileURLToPath(new URL("release.mjs", import.meta.url))
const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
const { name, version, exports } = manifest
const releaseTest = test.skipIf(process.platform === "win32")

function runRelease({ versions = "[]", login = true, args = [] } = {}) {
  const directory = mkdtempSync(join(tmpdir(), "opencode-release-test-"))
  const calls = join(directory, "calls")
  try {
    const scriptDirectory = join(directory, "scripts")
    const scriptCopy = join(scriptDirectory, "release.mjs")
    mkdirSync(scriptDirectory)
    copyFileSync(script, scriptCopy)
    writeFileSync(join(directory, "package.json"), JSON.stringify({
      ...manifest,
      publishConfig: { registry: "http://127.0.0.1:9/" },
    }))
    writeFileSync(calls, "")
    writeFileSync(join(directory, "bun"), "#!/bin/sh\nexit 0\n", { mode: 0o755 })
    writeFileSync(join(directory, "npm"), `#!/bin/sh
printf '%s\\n' "$*" >> "$RELEASE_CALLS"
case "$1" in
  view) printf '%s\\n' "$RELEASE_VERSIONS" ;;
  whoami) [ "$RELEASE_LOGIN" = yes ] || exit 1; echo test-account ;;
  pack) printf '%s\\n' "$RELEASE_PACK" ;;
  publish) exit 0 ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 })
    const result = spawnSync(process.execPath, [scriptCopy, ...args], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${directory}${delimiter}${process.env.PATH}`,
        GITHUB_ACTIONS: "",
        GITHUB_REF_TYPE: "",
        RELEASE_CALLS: calls,
        RELEASE_VERSIONS: versions,
        RELEASE_LOGIN: login ? "yes" : "no",
        RELEASE_PACK: JSON.stringify([{
          name,
          version,
          filename: "fixture.tgz",
          files: [{ path: exports["./gui-experimental"].slice(2), size: 1 }],
        }]),
      },
    })
    return { ...result, calls: readFileSync(calls, "utf8").split("\n") }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

releaseTest("release defaults to a dry run and requires an explicit publish flag", () => {
  const dryRun = runRelease()
  expect(dryRun.status).toBe(0)
  expect(dryRun.calls.find((call) => call.startsWith("publish "))).toContain("--dry-run=true")

  const publish = runRelease({ args: ["--publish"] })
  expect(publish.status).toBe(0)
  expect(publish.calls.find((call) => call.startsWith("publish "))).toContain("--dry-run=false")
})

releaseTest("release rejects an existing version, an older version, and a missing npm login", () => {
  const newer = `${Number(version.split(".")[0]) + 1}.0.0`
  for (const [input, message] of [
    [{ versions: JSON.stringify([version]) }, "already published"],
    [{ versions: JSON.stringify([newer]) }, "older than published version"],
    [{ login: false }, "Could not verify npm login"],
  ]) {
    const release = runRelease({ ...input, args: ["--publish"] })
    expect(release.status).toBe(1)
    expect(release.stderr).toContain(message)
    expect(release.calls.some((call) => call.startsWith("publish "))).toBe(false)
  }
})
