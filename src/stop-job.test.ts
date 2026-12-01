import { expect, test } from "bun:test"
import { stopBackgroundJob } from "./stop-job"

const job = { id: "job-1", sessionID: "session-1" }

test("stops the agent after cancellation wakes its session", async () => {
  let active = false
  const client: Parameters<typeof stopBackgroundJob>[0] = {
    experimental: {
      job: {
        async cancel(input) {
          expect(input).toEqual({ id: job.id })
          await Promise.resolve()
          active = true
        },
      },
    },
    session: {
      async interrupt(input) {
        expect(input).toEqual({ sessionID: job.sessionID, resume: false })
        const interrupted = active
        active = false
        return { interrupted }
      },
    },
  }

  expect(await stopBackgroundJob(client, job, "agent")).toBe("stopped")
  expect(active).toBe(false)
})

test("job-only stop leaves the agent alone, and failed cancellation is reported first", async () => {
  let interrupts = 0
  const client = {
    experimental: { job: { async cancel() {} } },
    session: { async interrupt() { interrupts++; return { interrupted: true } } },
  }
  expect(await stopBackgroundJob(client, job, "job")).toBe("stopped")

  client.experimental.job.cancel = async () => { throw new Error("Cancellation unavailable") }
  expect(await stopBackgroundJob(client, job, "agent")).toBe("stopError")
  expect(interrupts).toBe(0)
})

test("an interruption failure can be retried without cancelling the job again", async () => {
  let cancellations = 0
  let interrupts = 0
  const client = {
    experimental: { job: { async cancel() { cancellations++ } } },
    session: {
      async interrupt() {
        if (++interrupts === 1) throw new Error("Interruption unavailable")
        return { interrupted: false }
      },
    },
  }
  expect(await stopBackgroundJob(client, job, "agent")).toBe("interruptError")
  expect(await stopBackgroundJob(client, job, "agent-only")).toBe("stopped")
  expect(cancellations).toBe(1)
  expect(interrupts).toBe(2)
})
