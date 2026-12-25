import type { FastifyReply, FastifyRequest } from 'fastify'
import { traceIdOfRequest } from './observability-context.js'
import { eventView } from './task-policy.js'
import { isTerminalTaskStatus, type TaskRecord } from './task-records.js'
import type { FrameJobStreamPlan } from './frame-job.service.js'

const POLL_MS = 120
const MAX_STREAM_MS = 60_000
const RESTING_STATUSES = new Set([
  'awaiting_verification',
  'authorization_blocked',
  'awaiting_approval',
  'rate_limited',
])
const BUDGET_TERMINAL_EVENTS = new Set([
  'task.budget_settled',
  'task.budget_review_required',
  'task.budget_released',
])

async function successBudgetResolved(plan: FrameJobStreamPlan, task: TaskRecord): Promise<boolean> {
  if (task.status !== 'succeeded') return true
  const reservations = await plan.store.listReservations(plan.taskId)
  if (reservations.length === 0) return true
  const events = await plan.store.listEvents(plan.runtime.scope, plan.taskId, 0)
  return events.some((event) => BUDGET_TERMINAL_EVENTS.has(event.type))
}

async function streamShouldEnd(plan: FrameJobStreamPlan, task: TaskRecord): Promise<boolean> {
  if (!isTerminalTaskStatus(task.status) && !RESTING_STATUSES.has(task.status)) return false
  return successBudgetResolved(plan, task)
}

function writeChunk(reply: FastifyReply, chunk: string): boolean {
  if (reply.raw.writableEnded || reply.raw.destroyed) return false
  try {
    reply.raw.write(chunk)
    return true
  } catch {
    return false
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function eventChunk(seq: number, data: unknown): string {
  return `id: ${seq}\nevent: task\ndata: ${JSON.stringify(data)}\n\n`
}

async function writeTaskEvents(
  plan: FrameJobStreamPlan,
  reply: FastifyReply,
  state: { stopped: boolean },
  lastSeq: number,
): Promise<{ readonly sent: boolean; readonly lastSeq: number }> {
  const events = await plan.store.listEvents(plan.runtime.scope, plan.taskId, lastSeq)
  let last = lastSeq
  for (const event of events) {
    if (state.stopped || !(await plan.stillAuthorized())) return { sent: false, lastSeq: last }
    last = event.seq
    if (!writeChunk(reply, eventChunk(event.seq, eventView(event)))) return { sent: false, lastSeq: last }
  }
  return { sent: true, lastSeq: last }
}

function writeTerminalEnd(reply: FastifyReply, task: TaskRecord, lastSeq: number): void {
  writeChunk(
    reply,
    `event: end\ndata: ${JSON.stringify({
      jobId: task.id,
      status: task.status,
      progress: task.progress,
      nextAfter: lastSeq,
    })}\n\n`,
  )
}

async function streamEvents(
  plan: FrameJobStreamPlan,
  reply: FastifyReply,
  state: { stopped: boolean },
): Promise<void> {
  const deadline = Date.now() + MAX_STREAM_MS
  let last = plan.after
  while (!state.stopped && Date.now() < deadline) {
    if (!(await plan.stillAuthorized())) return
    const chunk = await writeTaskEvents(plan, reply, state, last)
    last = chunk.lastSeq
    if (!chunk.sent) return
    const task = await plan.store.findTask(plan.runtime.scope, plan.taskId)
    if (task === null) break
    if (await streamShouldEnd(plan, task)) {
      if (!(await plan.stillAuthorized())) return
      writeTerminalEnd(reply, task, last)
      return
    }
    await delay(POLL_MS)
  }
  if (!state.stopped) {
    writeChunk(reply, `event: end\ndata: ${JSON.stringify({ jobId: plan.taskId, reason: 'timeout' })}\n\n`)
  }
}

export async function serveFrameJobStream(
  plan: FrameJobStreamPlan,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const state = { stopped: false }
  const stop = (): void => {
    state.stopped = true
  }
  request.raw.on('close', stop)
  reply.raw.on('close', stop)
  reply.hijack()
  reply.raw.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
    'X-Trace-Id': traceIdOfRequest(request),
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  })
  writeChunk(reply, 'retry: 300\n\n')
  try {
    await streamEvents(plan, reply, state)
  } catch {
    // 断线后由客户端按 Last-Event-ID 重连补齐，此处仅收尾连接。
  } finally {
    request.raw.off('close', stop)
    reply.raw.off('close', stop)
    if (!reply.raw.writableEnded) reply.raw.end()
  }
}
