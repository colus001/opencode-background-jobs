import { describe, expect, test } from "bun:test"
import { elapsed, groupJobsByProject, jobTitle, projectLabel, shellPreview } from "./jobs"
import type { JobInfo } from "@opencode/client"

describe("job display", () => {
  test("uses the project name or falls back to the session folder", () => {
    expect(projectLabel("My project", "/repos/worktree")).toBe("My project")
    expect(projectLabel(" ", "/repos/worktree/")).toBe("worktree")
    expect(projectLabel(undefined, "C:\\repos\\worktree\\")).toBe("worktree")
    expect(projectLabel(undefined, "/")).toBe("/")
  })

  test("groups worktrees by project, and separates standalone folders and missing metadata", () => {
    const jobs = ["main", "worktree", "standalone", "other", "missing"].map(
      (sessionID) => ({ sessionID } as JobInfo),
    )
    const sessions = new Map([
      ["main", { projectID: "preview", location: { directory: "/repos/preview" } }],
      ["worktree", { projectID: "preview", location: { directory: "/worktrees/fix" } }],
      ["standalone", { projectID: "global", location: { directory: "/scratch/config" } }],
      ["other", { projectID: "global", location: { directory: "/scratch/scripts" } }],
    ])
    const projects = new Map([["preview", { canonical: "/repos/preview", name: "Preview" }]])

    const groups = [...groupJobsByProject(jobs, sessions, projects).values()]
    expect(groups.map(({ label, jobs }) => [label, jobs.map((job) => job.sessionID)])).toEqual([
      ["Preview", ["main", "worktree"]],
      ["config", ["standalone"]],
      ["scripts", ["other"]],
      [undefined, ["missing"]],
    ])
  })

  test("formats elapsed time without negative values", () => {
    expect(elapsed(1000, 0)).toBe("0s")
    expect(elapsed(0, 61000)).toBe("1m 1s")
    expect(elapsed(0, 3661000)).toBe("1h 1m 1s")
    expect(elapsed(0, 90001000)).toBe("1d 1h 0m 1s")
  })

  test("falls back to the shell command or subagent description", () => {
    expect(jobTitle({ kind: "shell", command: "bun test" } as JobInfo)).toBe("bun test")
    expect(jobTitle({ kind: "subagent", description: "Search code", agent: "explore" } as JobInfo)).toBe("Search code")
  })

  test("shortens long shell paths without hiding the command between them", () => {
    expect(shellPreview("mkdir -p /private/var/folders/example/opencode/ground-plan && pnpm dev >/private/var/folders/example/opencode/ground-plan/dev.log 2>&1"))
      .toBe("mkdir -p /…/ground-plan && pnpm dev >/…/dev.log 2>&1")
    expect(shellPreview("pnpm dev:preview --cwd /tmp/work")).toBe("pnpm dev:preview --cwd /tmp/work")
    expect(shellPreview("type C:\\Users\\Example\\development\\project\\debug.log")).toBe("type C:\\…\\debug.log")
  })
})
