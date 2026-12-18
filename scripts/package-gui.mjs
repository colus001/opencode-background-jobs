import { cp, writeFile } from "node:fs/promises"
import pkg from "../package.json" with { type: "json" }

const outdir = `dist/${pkg.name}`
await Bun.build({
  entrypoints: ["src/init.ts"],
  outdir,
  format: "cjs",
  target: "node",
  external: ["@opencode/plugin", "@opencode/ui"],
  throw: true,
})
await cp("src/locales", `${outdir}/locales`, { recursive: true })
await writeFile(`${outdir}/plugin.toml`, `id = "${pkg.name}"
name = "Background Jobs"
version = "${pkg.version}"
contract = "1.21"
description = "${pkg.description}"
capabilities = ["server-write"]
`)
