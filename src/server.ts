import type { JobInfo, Project, SessionInfo, ShellOutputOutput } from "@opencode/client"
import { groupJobsByProject } from "./jobs"
import { stopBackgroundJob } from "./stop-job"

export function localJobs(server: Pick<ServerService, "RequestAsync" | "EncodeUri">) {
  async function request<T>(method: "GET" | "POST", path: string, directory?: string): Promise<T> {
    const response = await server.RequestAsync(method, `/api/${path}`, undefined, {
      server: "local", timeout: 8, directory,
    })
    if (!response.ok) throw new Error(`OpenCode HTTP ${response.status}`)
    return response.json
  }

  const sessionPath = (id: string) => `session/${server.EncodeUri(id)}`
  const client = {
    experimental: { job: {
      cancel: ({ id }: { id: string }) => request<void>("POST", `experimental/job/${server.EncodeUri(id)}/cancel`),
    } },
    session: {
      interrupt: ({ sessionID }: { sessionID: string }) =>
        request<{ interrupted: boolean }>("POST", `${sessionPath(sessionID)}/interrupt?resume=false`),
    },
  }

  return {
    async list(previous: Map<string, SessionInfo | undefined>) {
      const { data: jobs } = await request<{ data: JobInfo[] }>("GET", "experimental/job?status=running")
      const ids = [...new Set(jobs.map(job => job.sessionID))]
      const [entries, projects] = await Promise.all([
        Promise.all(ids.map(async id => {
          const session = await request<{ data: SessionInfo }>("GET", sessionPath(id)).catch(() => undefined)
          return [id, session?.data ?? previous.get(id)] as const
        })),
        ids.length ? request<Project[]>("GET", "project").catch(() => []) : [],
      ])
      const sessions = new Map(entries)
      jobs.sort((a, b) => b.time.started - a.time.started)
      const groups = groupJobsByProject(jobs, sessions, new Map(projects.map(p => [p.id, p])))
      return { jobs, sessions, groups }
    },
    async output(id: string, directory?: string) {
      const limit = 32 * 1024
      const path = `shell/${server.EncodeUri(id)}/output?limit=${limit}`
      const read = async (suffix: string) => (await request<ShellOutputOutput>("GET", path + suffix, directory)).data
      const first = await read("")
      const cursor = Math.max(0, first.size - limit)
      const page = cursor ? await read(`&cursor=${cursor}`) : first
      return { text: page.output, tail: cursor > 0 || page.truncated }
    },
    stop(job: JobInfo, scope: "job" | "agent" | "agent-only") {
      return stopBackgroundJob(client, job, scope)
    },
  }
}
