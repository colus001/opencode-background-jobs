import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("..", import.meta.url))
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
const stableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const registry = `--registry=${manifest.publishConfig.registry}`
const network = [registry, "--fetch-retries=0", "--fetch-timeout=15000"]

function compareVersions(left, right) {
  const other = right.split(".").map(Number)
  for (const [index, part] of left.split(".").map(Number).entries()) {
    if (part !== other[index]) return part - other[index]
  }
  return 0
}

function run(command, args, capture = false) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
  })
  if (result.error) throw result.error
  return result
}

function requireSuccess(result, message) {
  if (result.status !== 0) throw new Error(message)
  return result.stdout
}

function checkVersion() {
  const { name, version } = manifest
  if (!stableVersion.test(version)) throw new Error("Use a stable x.y.z version in package.json.")
  if (process.env.GITHUB_REF_TYPE === "tag" && process.env.GITHUB_REF_NAME !== `v${version}`) {
    throw new Error(`The release tag must match package.json: v${version}.`)
  }

  const view = run("npm", ["view", name, "versions", "--json", "--loglevel=silent", "--prefer-online", ...network], true)
  const versions = JSON.parse(view.stdout || "null")
  if (view.status !== 0) {
    if (versions?.error?.code !== "E404") {
      throw new Error(`Could not check ${name} on npm: ${versions?.error?.summary ?? "no registry response"}.`)
    }
    console.log(`Version: ${name}@${version} (first release)`)
    return
  }
  if (!Array.isArray(versions) || !versions.every((item) => typeof item === "string")) {
    throw new Error(`Unexpected version response for ${name} from npm.`)
  }
  if (versions.includes(version)) throw new Error(`${name}@${version} is already published. Bump the version first.`)
  const newer = versions.find((item) => stableVersion.test(item) && compareVersions(item, version) > 0)
  if (newer) throw new Error(`${version} is older than published version ${newer}. Bump the version first.`)
  console.log(`Version: ${name}@${version} is newer than the published releases`)
}

function checkAuth() {
  const actionsOidc = process.env.GITHUB_ACTIONS === "true"
    && process.env.ACTIONS_ID_TOKEN_REQUEST_URL
    && process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN
  if (actionsOidc) {
    const nodeVersion = requireSuccess(run("node", ["--version"], true), "Could not check the Node.js version.").trim().replace(/^v/, "")
    const npmVersion = requireSuccess(run("npm", ["--version"], true), "Could not check the npm CLI version.").trim()
    if (compareVersions(nodeVersion, "22.14.0") < 0 || compareVersions(npmVersion, "11.5.1") < 0) {
      throw new Error("GitHub Actions trusted publishing requires Node 22.14+ and npm 11.5.1+.")
    }
    console.log("Auth: GitHub Actions OIDC is available; npm checks publisher permissions at publish time")
    return
  }
  const account = requireSuccess(
    run("npm", ["whoami", ...network], true),
    "Could not verify npm login. Run npm login, or configure trusted publishing for GitHub Actions.",
  ).trim()
  console.log(`Auth: npm account ${account}`)
}

function release() {
  const args = process.argv.slice(2)
  const publish = args.length === 1 && args[0] === "--publish"
  if (args.length && !publish) throw new Error("Usage: bun run release [--publish]")

  checkVersion()
  checkAuth()
  requireSuccess(run("bun", ["run", "typecheck"]), "Type checking failed.")
  requireSuccess(run("bun", ["test"]), "Tests failed.")
  requireSuccess(run("bun", ["run", "build"]), "Build failed.")

  const directory = mkdtempSync(join(tmpdir(), "opencode-background-jobs-release-"))
  try {
    // The build already ran; skip prepack so npm emits only the archive metadata.
    const packed = requireSuccess(
      run("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", directory], true),
      "Could not pack the release.",
    )
    const [archive] = JSON.parse(packed)
    if (archive?.name !== manifest.name || archive.version !== manifest.version) {
      throw new Error("Release archive does not match the checked package name and version.")
    }
    const guiEntry = manifest.exports["./gui-experimental"].replace(/^\.\//, "")
    if (!archive.files.some((file) => file.path === guiEntry && file.size > 0)) {
      throw new Error(`Release archive is missing ${guiEntry}.`)
    }
    requireSuccess(
      run("npm", ["publish", join(directory, archive.filename), "--access=public", "--tag=latest", `--dry-run=${!publish}`, ...network]),
      publish ? "npm publish failed." : "npm publish dry run failed.",
    )
    if (!publish) console.log("Release checks passed. Nothing was published. To publish: bun run release --publish")
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

try {
  release()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
