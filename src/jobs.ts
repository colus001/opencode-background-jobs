import type { JobInfo, Project, SessionInfo } from "@opencode/client"

export function groupJobsByProject(
  jobs: readonly JobInfo[],
  sessions: ReadonlyMap<string, Pick<SessionInfo, "projectID" | "location"> | undefined>,
  projects: ReadonlyMap<string, Pick<Project, "name" | "canonical">>,
) {
  const groups = new Map<string, { label?: string; jobs: JobInfo[] }>()
  for (const job of jobs) {
    const session = sessions.get(job.sessionID)
    const directory = session?.location.directory
    const projectID = session?.projectID
    const project = projectID && projectID !== "global" ? projects.get(projectID) : undefined
    const key = projectID && projectID !== "global"
      ? `project:${projectID}`
      : directory ? `directory:${directory}` : "unknown"

    let group = groups.get(key)
    if (!group) {
      group = { label: directory ? projectLabel(project?.name, project?.canonical || directory) : undefined, jobs: [] }
      groups.set(key, group)
    }
    group.jobs.push(job)
  }
  return groups
}

export function projectLabel(name: string | undefined, directory: string): string {
  return name?.trim() || directory.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || directory
}

export function jobTitle(job: JobInfo): string {
  if (job.title?.trim()) return job.title
  if (job.kind === "shell") return job.command
  if (job.kind === "subagent") return job.description || job.agent
  return job.kind
}

export function shellPreview(command: string): string {
  return command.replace(/(^|[\s<>])((?:\/|[A-Za-z]:[\\/])[^\s"';&|<>()]+)/g, (match, prefix: string, path: string) => {
    if (path.length <= 32) return match
    const separator = path.includes("/") ? "/" : "\\"
    const root = path.startsWith("/") ? "" : path.slice(0, 2)
    return `${prefix}${root}${separator}…${separator}${projectLabel(undefined, path)}`
  })
}

export function elapsed(started: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - started) / 1000))
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`
  const minutesAndSeconds = `${Math.floor((seconds % 3600) / 60)}m ${seconds % 60}s`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ${minutesAndSeconds}`
  return `${Math.floor(seconds / 86400)}d ${Math.floor((seconds % 86400) / 3600)}h ${minutesAndSeconds}`
}
