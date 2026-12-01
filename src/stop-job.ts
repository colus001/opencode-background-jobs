import type { OpenCodeClient } from "@opencode/client"

type StopClient = {
  experimental: { job: Pick<OpenCodeClient["experimental"]["job"], "cancel"> }
  session: Pick<OpenCodeClient["session"], "interrupt">
}

export async function stopBackgroundJob(
  client: StopClient,
  job: { id: string; sessionID: string },
  scope: "job" | "agent" | "agent-only",
): Promise<"stopped" | "stopError" | "interruptError"> {
  if (scope !== "agent-only") {
    try {
      await client.experimental.job.cancel({ id: job.id })
    } catch {
      return "stopError"
    }
  }

  if (scope !== "job") {
    try {
      // Cancelling a job can wake the owning session to process its completion notice.
      await client.session.interrupt({ sessionID: job.sessionID, resume: false })
    } catch {
      return "interruptError"
    }
  }

  return "stopped"
}
