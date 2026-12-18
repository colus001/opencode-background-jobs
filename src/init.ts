import plugin = require("@opencode/plugin")
import ui = require("@opencode/ui")
import type { JobInfo, JobShell } from "@opencode/client"
import { elapsed, jobTitle, shellPreview } from "./jobs"
import { localJobs } from "./server"

type Detail =
  | { kind: "output"; job: JobShell; page?: { text: string; tail: boolean }; failed?: boolean }
  | { kind: "stop"; job: JobInfo; error?: "stopError" | "interruptError"; busy?: boolean }

export = plugin.defineWindow(ctx => {
  const { Server, Dialog, Tabs, I18n } = ctx.services
  const api = localJobs(Server)
  const changed = ctx.CreateSignal()
  const t = (key: string, args?: Record<string, unknown>) => I18n.T(key, args)
  let snapshot: Awaited<ReturnType<typeof api.list>> | undefined
  let detail: Detail | undefined
  let failed = false
  let timer: TaskHandle | undefined
  let pending: TaskHandle | undefined
  let revision = 0

  function reset() {
    revision++
    if (timer) task.cancel(timer)
    if (pending) task.cancel(pending)
    timer = pending = undefined
    snapshot = detail = undefined
    failed = false
  }

  function close() {
    reset()
    Dialog.Close()
  }

  function openSession(sessionId: string) {
    close()
    Tabs.Open({ server: "local", sessionId, focus: true })
  }

  function refresh() {
    if (pending || detail?.kind === "stop") return
    const current = revision
    const output = detail
    pending = task.spawn(async () => {
      try {
        if (output) {
          const directory = snapshot?.sessions.get(output.job.sessionID)?.location.directory
          output.page = await api.output(output.job.shellID, directory)
          output.failed = false
        } else {
          const next = await api.list(snapshot?.sessions ?? new Map())
          if (current !== revision) return
          snapshot = next
          failed = false
        }
      } catch {
        if (current !== revision) return
        if (output) output.failed = true
        else failed = true
      } finally {
        if (current === revision) {
          pending = undefined
          changed.Fire()
        }
      }
    })
  }

  function show(next?: Detail) {
    revision++
    if (pending) task.cancel(pending)
    pending = undefined
    detail = next
    changed.Fire()
    refresh()
  }

  function open() {
    if (Dialog.IsOpen("jobs")) return
    reset()
    Dialog.Open("jobs")
    show()
    let tick = 0
    function update() {
      if (!Dialog.IsOpen("jobs")) return reset()
      tick++
      if (!detail) changed.Fire()
      if (tick % (detail ? 2 : 5) === 0) refresh()
      timer = task.delay(1, update)
    }
    timer = task.delay(1, update)
  }

  function stop(target: Extract<Detail, { kind: "stop" }>, agent: boolean) {
    if (target !== detail || target.busy) return
    const retry = target.error === "interruptError"
    if (!retry && !snapshot?.jobs.some(job => job.id === target.job.id)) return show()
    target.busy = true
    changed.Fire()
    // A confirmed cancellation may wake the agent. Finish the requested interrupt
    // even if the user dismisses the dialog in the meantime.
    task.spawn(async () => {
      const result = await api.stop(target.job, retry ? "agent-only" : agent ? "agent" : "job")
      if (target !== detail) return
      if (result !== "stopError") snapshot = undefined
      if (result === "stopped") return show()
      target.error = result
      target.busy = false
      changed.Fire()
    })
  }

  function render(view: View) {
    const button = (text: string, run: () => void, props: UiButtonProps = {}) =>
      ui.button({ text, size: "small", variant: "ghost", onPress: view.Handler(run), ...props })
    const message = (key: string, error = false) =>
      ui.text(t(key), { wrap: true, color: error ? "status-danger" : "text-weak", size: 13 })
    const target = detail
    const busy = target?.kind === "stop" && target.busy
    const heading = target ? target.kind === "output" ? "shellOutput" : "stopConfirm" : "title"
    const header = ui.row({ align: "center", gap: 8 }, [
      ui.text(t(heading), { grow: 1, weight: "semibold", size: 16 }),
      target ? button(t("backToJobs"), () => show(), {
        autofocus: true, disabled: busy, focusReturn: `${target.kind}:${target.job.id}`,
      }) : button(t("refresh"), refresh),
      button(t("close"), close),
    ])
    const body: UiNode[] = []
    if (target) {
      body.push(ui.text(target.kind === "output" ? target.job.command : jobTitle(target.job),
        { wrap: true, mono: true, selectable: true, size: 13 }))
    }
    if (target?.kind === "output") {
      if (target.failed) body.push(message("outputError", true))
      if (target.page?.tail) body.push(message("outputTail"))
      if (target.page?.text) {
        body.push(ui.col({ key: target.job.id, scrollY: true, stickBottom: true, grow: 1, minH: 0, pad: 12, fill: "surface-1" }, [
          ui.text(target.page.text, { mono: true, wrap: true, selectable: true, size: 12 }),
        ]))
      } else if (!target.failed) body.push(message(target.page ? "outputEmpty" : "outputLoading"))
    } else if (target) {
      const retry = target.error === "interruptError"
      body.push(message("stopDescription"))
      if (target.error) body.push(message(target.error, true))
      body.push(ui.row({ gap: 8, justify: "end" }, [
        !retry && button(t("stopOnly"), () => stop(target, false), { disabled: busy, variant: "outline" }),
        button(t(busy ? "stopping" : retry ? "retryInterrupt" : "stopWithAgent"), () => stop(target, true),
          { disabled: busy, variant: "danger" }),
      ]))
    } else if (failed) body.push(message("error", true))
    else if (!snapshot) body.push(message("loading"))
    else if (!snapshot.jobs.length) body.push(message("empty"))
    else {
      const { jobs, sessions, groups } = snapshot
      body.push(ui.text(t("running", { count: jobs.length }), { color: "text-weak", size: 12 }))
      const rows: UiNode[] = []
      for (const [key, group] of groups) {
        rows.push(ui.text(group.label || t("projectUnknown"), { key, weight: "semibold", pt: 8, size: 13 }))
        for (const job of group.jobs) {
          const title = sessions.get(job.sessionID)?.title?.trim() || job.sessionID
          const shell = job.kind === "shell"
          rows.push(ui.col({ key: job.id, gap: 6, pad: 10, fill: "surface-1", radius: 6 }, [
            ui.row({ align: "center", gap: 6 }, [
              button(title, () => openSession(job.sessionID), { shrink: true, minW: 0, label: `${t("openSession")}: ${title}` }),
              ui.text(elapsed(job.time.started, Date.now()), { grow: 1, size: 12, tabular: true, color: "text-weak" }),
              shell && button(t("viewOutput"), () => show({ kind: "output", job }), { key: `output:${job.id}` }),
              job.kind === "subagent" && button(t("openAgent"), () => openSession(job.childSessionID)),
              button(t("stop"), () => show({ kind: "stop", job }), { key: `stop:${job.id}` }),
            ]),
            ui.text(`${job.kind}  ·  ${shell ? shellPreview(job.command) : jobTitle(job)}`,
              { mono: shell, truncate: true, size: 12, color: "text-weak" }),
          ]))
        }
      }
      body.push(ui.col({ key: "list", scrollY: true, minH: 0, grow: 1, gap: 8 }, rows))
    }
    return ui.col({ h: "full", pad: 20, gap: 12 }, [header, ...body])
  }

  ctx.AddDialog({
    id: "jobs", title: t("title"), size: "large", onDismiss: reset,
    render: view => view.Memo("jobs", changed.Version(), () => render(view)),
  })
  ctx.AddTitlebarItem({ id: "open", show: () => ({ label: t("title"), icon: "terminal" }), run: open })
  ctx.AddCommand({ id: "open", title: t("open"), keywords: "background jobs shell subagent", run: open })
})
