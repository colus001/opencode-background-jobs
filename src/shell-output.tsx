import { usePlugin } from "@opencode/plugin/gui"
import { createSignal, onCleanup, onMount, Show } from "solid-js"

const outputLimit = 32 * 1024

export function ShellOutput(props: { id: string; directory?: string }) {
  const ctx = usePlugin()
  const [output, setOutput] = createSignal("")
  const [showingTail, setShowingTail] = createSignal(false)
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal(false)
  const controller = new AbortController()
  let inFlight = false
  let pane: HTMLPreElement | undefined

  async function refresh() {
    if (inFlight || controller.signal.aborted) return
    inFlight = true
    try {
      const client = ctx.client
      const input = {
        id: props.id,
        location: props.directory ? { directory: props.directory } : undefined,
        limit: outputLimit,
      }
      const options = { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]) }
      const first = (await client.shell.output(input, options)).data
      const cursor = Math.max(0, first.size - outputLimit)
      const page = cursor > 0 ? (await client.shell.output({ ...input, cursor }, options)).data : first
      if (controller.signal.aborted) return

      const follow = !pane || pane.scrollHeight - pane.scrollTop - pane.clientHeight <= 4
      setOutput(page.output)
      setShowingTail(cursor > 0 || page.truncated)
      if (follow && pane) pane.scrollTop = pane.scrollHeight
      setError(false)
    } catch {
      if (!controller.signal.aborted) setError(true)
    } finally {
      inFlight = false
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  onMount(() => {
    void refresh()
    const timer = setInterval(() => void refresh(), 2000)
    onCleanup(() => {
      clearInterval(timer)
      controller.abort()
    })
  })

  return (
    <>
      <Show when={error()}>
        <p class="background-jobs-message" role="alert">{ctx.t("outputError")}</p>
      </Show>
      <Show when={showingTail()}>
        <p class="background-jobs-output-note">{ctx.t("outputTail")}</p>
      </Show>
      <Show when={output()} fallback={
        <Show when={!error()}>
          <p class="background-jobs-message" role="status">{ctx.t(loading() ? "outputLoading" : "outputEmpty")}</p>
        </Show>
      }>
        <pre ref={pane} class="background-jobs-output" tabIndex={0} aria-label={ctx.t("shellOutput")}>{output()}</pre>
      </Show>
    </>
  )
}
