import { expect, test } from "bun:test"
import en from "./locales/en.json"
import ko from "./locales/ko.json"

// Exercise the same CommonJS entry and host boundaries Desktop uses.
async function desktop() {
  const build = await Bun.build({
    entrypoints: ["src/init.ts"], target: "node", format: "cjs",
    external: ["@opencode/plugin", "@opencode/ui"],
  })
  const tasks: Promise<void>[] = []
  const task = {
    spawn(fn: () => Promise<void>) { tasks.push(fn()); return {} },
    delay: () => ({}),
    cancel: () => {},
  }
  const ui = {
    row: (_: unknown, children: unknown[]) => children,
    col: (_: unknown, children: unknown[]) => children,
    text: (text: string) => text,
    button: (props: UiButtonProps) => props,
  }
  const mod = { exports: undefined as any }
  const load = new Function("module", "require", "task", await build.outputs[0].text())
  load(mod, (name: string) => name === "@opencode/ui" ? ui : { defineWindow: (setup: unknown) => setup }, task)
  const calls: { method: string; path: string; options: ServerRequestOptions }[] = []
  const tabs: TabOpenSpec[] = []
  const job = { kind: "shell", command: "test", time: { started: 1 }, id: "j", shellID: "s", sessionID: "closed" }
  const responses = new Map<string, unknown>([
    ["/api/experimental/job?status=running", { data: [job] }],
    ["/api/session/closed", { data: { title: "Closed tab", location: { directory: "/sample" } } }],
    ["/api/project", []],
    ["/api/shell/s/output?limit=32768", { data: { size: 33000 } }],
    ["/api/shell/s/output?limit=32768&cursor=232", { data: { output: "last line" } }],
    ["/api/experimental/job/j/cancel", null],
    ["/api/session/closed/interrupt?resume=false", { interrupted: true }],
  ])
  let open = false
  let dialog: DialogSpec, command: CommandSpec, titlebar: TitlebarItemSpec
  mod.exports({
    services: {
      Server: {
        EncodeUri: encodeURIComponent,
        async RequestAsync(method: string, path: string, _: unknown, options: ServerRequestOptions) {
          calls.push({ method, path, options })
          return { ok: responses.has(path), json: responses.get(path) }
        },
      },
      Dialog: { Open() { open = true }, Close() { open = false }, IsOpen: () => open },
      Tabs: { Open: (tab: TabOpenSpec) => tabs.push(tab) },
      I18n: { T: (key: string) => key },
    },
    CreateSignal: () => ({ Version: () => 0, Fire() {} }),
    AddDialog(spec: DialogSpec) { dialog = spec },
    AddCommand(spec: CommandSpec) { command = spec },
    AddTitlebarItem(spec: TitlebarItemSpec) { titlebar = spec },
  })
  const view = { Memo: (_: string, __: number, fn: Function) => fn(), Handler: (fn: Function) => fn }
  const render = () => (dialog.render(view as View, {}) as any).flat(Infinity)
  return {
    calls, tabs, responses, render,
    open: () => titlebar.run!(),
    command: () => command.run(),
    press: (text: string) => render().find((node: any) => node?.text === text).onPress(),
    async settle() { while (tasks.length) await tasks.shift() },
  }
}

test("dialog reads closed sessions, follows shell tail and opens the local tab", async () => {
  const d = await desktop()
  d.open()
  expect(d.render()).toContain("loading")
  d.press("refresh")
  await d.settle()
  expect(d.calls.filter(c => c.path.includes("status="))).toHaveLength(1)
  d.press("viewOutput")
  await d.settle()
  expect(d.render()).toContain("last line")
  expect(d.calls.at(-1)?.options.directory).toBe("/sample")
  d.press("backToJobs")
  await d.settle()
  d.press("Closed tab")
  expect(d.tabs).toEqual([{ server: "local", sessionId: "closed", focus: true }])
  expect(d.calls.every(c => c.options.server === "local" && c.method === "GET")).toBe(true)
})

test("mutations require confirmation, cancel first and interrupt only once", async () => {
  const d = await desktop()
  d.command()
  await d.settle()
  d.press("stop")
  expect(d.calls.every(c => c.method === "GET")).toBe(true)
  d.press("stopWithAgent")
  await d.settle()
  expect(d.calls.filter(c => c.method === "POST").map(c => c.path)).toEqual([
    "/api/experimental/job/j/cancel", "/api/session/closed/interrupt?resume=false",
  ])
  expect(d.calls.every(c => c.options.server === "local")).toBe(true)
})

test("refresh recovers from disconnection and displays an empty list", async () => {
  const d = await desktop()
  d.responses.clear()
  d.open()
  await d.settle()
  expect(d.render()).toContain("error")
  d.responses.set("/api/experimental/job?status=running", { data: [] })
  d.press("refresh")
  await d.settle()
  expect(d.render()).toContain("empty")
  expect(Object.keys(ko).sort()).toEqual(Object.keys(en).sort())
})
