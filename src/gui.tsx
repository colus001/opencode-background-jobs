import { Command, Plugin, Style, TitlebarItem, usePlugin, type DialogHandle } from "@opencode/plugin/gui"
import type { JobInfo, Project, SessionInfo } from "@opencode/client"
import { batch, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js"
import { createStore, reconcile } from "solid-js/store"
import { elapsed, groupJobsByProject, jobTitle, shellPreview } from "./jobs"
import { ShellOutput } from "./shell-output"
import styles from "./jobs.css?inline"

const icons = {
  refresh: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M13 7A5 5 0 1 0 12 11M13 3v4H9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  close: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="m4 4 8 8m0-8-8 8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
}

const labels = {
  en: {
    title: "Background jobs",
    open: "Open background jobs",
    loading: "Looking for running jobs…",
    empty: "No background jobs are running.",
    refresh: "Refresh",
    close: "Close",
    error: "Couldn't load background jobs. Try again.",
    openSession: "Open session",
    projectUnknown: "Unknown project",
    running: "{{count}} running",
    viewOutput: "View output",
    backToJobs: "Back to jobs",
    shellOutput: "Shell output",
    outputLoading: "Loading output…",
    outputEmpty: "No output yet.",
    outputError: "Couldn’t read shell output. Retrying…",
    outputTail: "Showing recent output.",
    openAgent: "Open agent session",
    stop: "Stop",
    stopOnly: "Stop job only",
    stopWithAgent: "Stop job and agent",
    stopping: "Stopping…",
    stopConfirm: "Stop this background job?",
    stopDescription: "The session’s agent may start the job again. To prevent that, you can also interrupt the agent’s current turn. The session and its history are kept.",
    interruptError: "Couldn’t interrupt the session’s agent. Try again.",
    stopError: "Couldn’t stop the job. Try again.",
    stopAfterInterruptError: "The agent was interrupted, but the job couldn’t be stopped. Try stopping the job again.",
  },
  ko: {
    title: "백그라운드 작업",
    open: "백그라운드 작업 열기",
    loading: "실행 중인 작업을 확인하는 중…",
    empty: "실행 중인 백그라운드 작업이 없습니다.",
    refresh: "새로고침",
    close: "닫기",
    error: "작업 목록을 불러오지 못했습니다. 다시 시도해 주세요.",
    openSession: "세션 열기",
    projectUnknown: "알 수 없는 프로젝트",
    running: "{{count}}개 실행 중",
    viewOutput: "로그 보기",
    backToJobs: "작업 목록으로",
    shellOutput: "셸 출력",
    outputLoading: "출력을 불러오는 중…",
    outputEmpty: "아직 출력이 없습니다.",
    outputError: "셸 출력을 읽지 못했습니다. 다시 시도하는 중…",
    outputTail: "최근 출력만 표시합니다.",
    openAgent: "에이전트 세션 열기",
    stop: "중지",
    stopOnly: "작업만 중지",
    stopWithAgent: "작업과 에이전트 중지",
    stopping: "중지 중…",
    stopConfirm: "이 백그라운드 작업을 중지할까요?",
    stopDescription: "세션 에이전트가 작업을 다시 시작할 수 있습니다. 이를 막으려면 에이전트의 현재 응답도 함께 중단할 수 있습니다. 세션과 기록은 그대로 남습니다.",
    interruptError: "세션 에이전트를 중단하지 못했습니다. 다시 시도해 주세요.",
    stopError: "작업을 중지하지 못했습니다. 다시 시도해 주세요.",
    stopAfterInterruptError: "에이전트는 중단했지만 작업을 중지하지 못했습니다. 작업 중지를 다시 시도해 주세요.",
  },
}

type JobDetail = {
  id: string
  title: string
  trigger: EventTarget | null
} & ({ kind: "output"; directory?: string } | { kind: "stop"; sessionID: string })

type StopError = "interruptError" | "stopError" | "stopAfterInterruptError"

function JobsView(props: { close: () => void }) {
  const ctx = usePlugin<{ icons: typeof icons }>()
  const [jobs, setJobs] = createStore<JobInfo[]>([])
  const [sessions, setSessions] = createSignal(new Map<string, SessionInfo | undefined>())
  const [projects, setProjects] = createSignal(new Map<string, Project>())
  const groups = createMemo(() => groupJobsByProject(jobs, sessions(), projects()))
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal(false)
  const [now, setNow] = createSignal(Date.now())
  const [detail, setDetail] = createSignal<JobDetail>()
  const [stopping, setStopping] = createSignal<"job" | "agent">()
  const [stopError, setStopError] = createSignal<StopError>()
  const builtinServer = () => ctx.servers.list().find((id) => ctx.servers.get(id)?.builtin)
  let disposed = false
  let inFlight = false
  let refreshAgain = false
  let stopRevision = 0
  let listPane: HTMLDivElement | undefined

  function openSession(id: string) {
    const server = builtinServer()
    if (!server) return
    props.close()
    ctx.tabs.open({ server, id }, { focus: true })
  }

  async function refresh() {
    if (disposed) return
    if (inFlight) {
      refreshAgain = true
      return
    }
    inFlight = true
    const revision = stopRevision
    try {
      const client = ctx.client
      const list = await client.experimental.job.list({ status: "running" })
      if (disposed || revision !== stopRevision) return
      const ids = [...new Set(list.map((job) => job.sessionID))]
      const [details, projectList] = await Promise.all([
        Promise.all(ids.map(async (id) => [
          id,
          await client.session.get({ sessionID: id }).catch(() => undefined),
        ] as const)),
        ids.length ? client.project.list({}).catch(() => undefined) : [],
      ])
      if (disposed || revision !== stopRevision) return
      batch(() => {
        setSessions((previous) => new Map(details.map(([id, info]) => [id, info ?? previous.get(id)])))
        if (projectList) setProjects(new Map(projectList.map((project) => [project.id, project])))
        setJobs(reconcile(list.sort((a, b) => b.time.started - a.time.started)))
        setError(false)
      })
    } catch {
      if (!disposed && revision === stopRevision) setError(true)
    } finally {
      inFlight = false
      if (!disposed) setLoading(false)
      if (refreshAgain) {
        refreshAgain = false
        void refresh()
      }
    }
  }

  function backToJobs() {
    const trigger = detail()?.trigger
    setDetail(undefined)
    setStopError(undefined)
    queueMicrotask(() => {
      if (disposed || detail()) return
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus()
      else listPane?.focus()
    })
  }

  async function stopJob(view: Extract<JobDetail, { kind: "stop" }>, scope: "job" | "agent") {
    if (stopping()) return
    const { id, sessionID } = view
    if (!jobs.some((running) => running.id === id)) {
      backToJobs()
      return
    }
    setStopping(scope)
    setStopError(undefined)
    let failure: StopError = "stopError"
    try {
      const client = ctx.client
      if (scope === "agent") {
        failure = "interruptError"
        const { interrupted } = await client.session.interrupt({ sessionID, resume: false })
        failure = interrupted ? "stopAfterInterruptError" : "stopError"
      }
      await client.experimental.job.cancel({ id })
      if (disposed) return
      stopRevision++
      setJobs(reconcile(jobs.filter((running) => running.id !== id)))
      backToJobs()
      void refresh()
    } catch {
      if (!disposed) setStopError(failure)
    } finally {
      if (!disposed) setStopping(undefined)
    }
  }

  function viewOutput(job: JobInfo, directory: string | undefined, trigger: EventTarget | null) {
    if (job.kind !== "shell") return
    setDetail({ kind: "output", id: job.shellID, title: job.command, directory, trigger })
  }

  onMount(() => {
    void refresh()
    const refreshTimer = setInterval(() => void refresh(), 5000)
    const clockTimer = setInterval(() => setNow(Date.now()), 1000)
    onCleanup(() => {
      disposed = true
      clearInterval(refreshTimer)
      clearInterval(clockTimer)
    })
  })

  return (
    <ctx.ui.Dialog
      title={ctx.t("title")}
      size={detail()?.kind === "output" ? "x-large" : "fit"}
      closable={!!detail()}
    >
      <div class="opencode-background-jobs background-jobs-list-view" ref={listPane} hidden={!!detail()} tabIndex={-1} aria-label={ctx.t("title")}>
        <div class="background-jobs-header">
          <div class="background-jobs-header-title">
            <span aria-hidden="true">{ctx.t("title")}</span>
            <span class="background-jobs-header-status" role="status">
              <Show when={!error()}>
                <span aria-hidden="true">·</span>
                {" "}
                {loading() ? ctx.t("loading") : ctx.t("running", { count: jobs.length })}
              </Show>
            </span>
          </div>
          <div class="background-jobs-header-actions">
            <ctx.ui.Tooltip value={ctx.t("refresh")}>
              <ctx.ui.IconButton icon={ctx.icons.refresh} label={ctx.t("refresh")} size="small" onClick={() => void refresh()} />
            </ctx.ui.Tooltip>
            <ctx.ui.IconButton icon={ctx.icons.close} label={ctx.t("close")} size="small" onClick={props.close} />
          </div>
        </div>
        <Show when={error()}>
          <p class="background-jobs-message" role="alert">{ctx.t("error")}</p>
        </Show>
        <Show when={jobs.length > 0} fallback={
          <Show when={!loading() && !error()}>
            <p class="background-jobs-message">{ctx.t("empty")}</p>
          </Show>
        }>
          <div class="background-jobs-groups">
            <For each={[...groups().keys()]}>
              {(key) => (
                <section>
                  <h2 class="background-jobs-group-title">
                    {groups().get(key)?.label || ctx.t("projectUnknown")}
                    <span class="background-jobs-count">{groups().get(key)?.jobs.length}</span>
                  </h2>
                  <ul class="background-jobs-list" role="list">
                    <For each={groups().get(key)?.jobs}>{renderJob}</For>
                  </ul>
                </section>
              )}
            </For>
          </div>
        </Show>
      </div>
      <Show when={detail()} keyed>
        {(view) => (
          <div class="opencode-background-jobs" classList={{ "background-jobs-output-view": view.kind === "output" }}>
            <div class="background-jobs-toolbar">
              <h2
                class="background-jobs-detail-title"
                tabIndex={-1}
                ref={(heading) => queueMicrotask(() => { if (heading.isConnected) heading.focus() })}
              >
                {ctx.t(view.kind === "output" ? "shellOutput" : "stopConfirm")}
              </h2>
              <ctx.ui.Button size="small" onClick={backToJobs} disabled={!!stopping()}>{ctx.t("backToJobs")}</ctx.ui.Button>
            </div>
            <p class="background-jobs-detail-task">
              {view.kind === "output" ? <code>{view.title}</code> : view.title}
            </p>
            {view.kind === "output" ? (
              <ShellOutput id={view.id} directory={view.directory} />
            ) : (
              <>
                <p>{ctx.t("stopDescription")}</p>
                <Show when={stopError()}>
                  {(message) => <p class="background-jobs-message" role="alert">{ctx.t(message())}</p>}
                </Show>
                <div class="background-jobs-actions">
                  <ctx.ui.Button disabled={!!stopping()} busy={stopping() === "job"} onClick={() => void stopJob(view, "job")}>
                    {ctx.t(stopping() === "job" ? "stopping" : "stopOnly")}
                  </ctx.ui.Button>
                  <ctx.ui.Button variant="danger" disabled={!!stopping()} busy={stopping() === "agent"} onClick={() => void stopJob(view, "agent")}>
                    {ctx.t(stopping() === "agent" ? "stopping" : "stopWithAgent")}
                  </ctx.ui.Button>
                </div>
              </>
            )}
          </div>
        )}
      </Show>
    </ctx.ui.Dialog>
  )

  function renderJob(job: JobInfo) {
    const session = () => sessions().get(job.sessionID)
    const sessionTitle = () => session()?.title?.trim() || job.sessionID
    return (
      <li class="background-jobs-row">
        <div class="background-jobs-row-main">
          <button
            type="button"
            class="background-jobs-session"
            aria-label={`${ctx.t("openSession")}: ${sessionTitle()}`}
            disabled={!builtinServer()}
            onClick={() => openSession(job.sessionID)}
          >
            <span class="background-jobs-session-title">{sessionTitle()}</span>
            <svg class="background-jobs-arrow" aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5">
              <path d="M4 12l8-8M6 4h6v6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
          <div class="background-jobs-command">
            <Show when={job.kind === "shell"}>
              <span aria-hidden="true"><ctx.ui.Icon name="terminal" size="small" /></span>
            </Show>
            <span class="background-jobs-kind">{job.kind}</span>
            <span class="background-jobs-task" classList={{ "background-jobs-shell": job.kind === "shell" }}>
              {job.kind === "shell" ? shellPreview(job.command) : jobTitle(job)}
            </span>
          </div>
        </div>
        <div class="background-jobs-row-controls">
          <span class="background-jobs-elapsed">{elapsed(job.time.started, now())}</span>
          <Show when={job.kind === "shell"}>
            <ctx.ui.Button size="small" variant="ghost" onClick={(event) => viewOutput(job, session()?.location.directory, event.currentTarget)}>
              {ctx.t("viewOutput")}
            </ctx.ui.Button>
          </Show>
          <Show when={job.kind === "subagent" && job.childSessionID}>
            {(child) => (
              <ctx.ui.Button size="small" variant="ghost" disabled={!builtinServer()} onClick={() => openSession(child())}>
                {ctx.t("openAgent")}
              </ctx.ui.Button>
            )}
          </Show>
          <ctx.ui.Button size="small" variant="ghost-muted" onClick={(event) => setDetail({ kind: "stop", id: job.id, sessionID: job.sessionID, title: jobTitle(job), trigger: event.currentTarget })}>
            {ctx.t("stop")}
          </ctx.ui.Button>
        </div>
      </li>
    )
  }
}

export default Plugin.define({
  icons,
  i18n: labels,
  setup(ctx) {
    ctx.add(Style, styles)
    let dialog: DialogHandle | undefined
    const open = () => {
      dialog?.close()
      dialog = ctx.dialogs.open((handle) => <JobsView close={() => handle.close()} />)
    }
    ctx.add(TitlebarItem, (): TitlebarItem => ({ id: "open", label: ctx.t("title"), icon: "terminal", run: open }))
    ctx.add(Command, () => ({ id: "open", title: ctx.t("open"), keywords: "background jobs shell subagent", run: open }))
  },
})
