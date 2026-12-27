import { advance } from './hypit-jobs.js'
import { tilesOutput } from './hypit-pages.js'
import { InvalidOutput, unavailable, type Session, type RunInput } from './hypit-runtime.js'
import type { Progress } from './hypit-ledger.js'
import type { Outcome } from './media-action.js'
import { deniedMedia, invalidMedia } from './media-fields.js'

function pending(input: RunInput, p?: Progress): Outcome {
  const { action, maxJobs } = input.order
  return { status: 'pending', action, maxJobs, completedJobs: p?.jobs.filter((j) => j.usage).length ?? 0 }
}
function summary(input: RunInput, p: Progress): Outcome {
  const { order, plan } = input
  const { action, jobId, nodeId, maxJobs } = order
  if (p.failure) return { status: 'failed', action, code: p.failure }
  const first = p.pages[0]
  if (!first) return unavailable()
  const data =
    plan.action === 'cut'
      ? { startMs: plan.startMs, endMs: plan.endMs, ...p.duration, width: first.width, height: first.height }
      : {
          frameCount: p.pages.reduce((n, page) => n + page.indexes.length, 0),
          columns: plan.spec.columns,
          rows: plan.spec.rows,
          cell: plan.spec.cell,
          labelTime: plan.spec.labelTime,
          truncated: p.truncated,
        }
  return {
    status: 'succeeded',
    action,
    jobId,
    nodeId,
    maxJobs,
    completedJobs: p.jobs.length,
    pageCount: p.pages.length,
    data,
  }
}
async function processRun(s: Session) {
  try {
    if (s.plan.action === 'tiles') return await tilesOutput(s)
    return s.progress.pages.length > 0 || (await advance(s, 0))
  } catch (error) {
    if (!(error instanceof InvalidOutput)) throw error
    s.progress.failure = error.message
    return true
  }
}
export async function runOutput(input: RunInput): Promise<Outcome> {
  const { ledger, order, authorize } = input
  await authorize()
  if (order.action === 'tiles' && !input.tiles) return unavailable()
  const claim = await ledger.claim(order)
  if (claim.kind === 'busy') return pending(input)
  if (claim.kind === 'conflict') return invalidMedia()
  if (claim.kind === 'done') {
    if (claim.run.order.fingerprint !== order.fingerprint) return deniedMedia()
    return summary(input, claim.run.progress)
  }
  if (claim.kind !== 'leased') return unavailable()
  return execute(input, claim.lease, claim.progress, claim.requiredUnits ?? [])
}
async function execute(
  input: RunInput,
  lease: import('./hypit-ledger.js').Lease,
  progress: Progress,
  requiredUnits: Session['requiredUnits'],
) {
  const { ledger, authorize } = input
  const checkpoint = () => ledger.save(lease, progress, 'running')
  const finished = await processRun({ ...input, progress, checkpoint, requiredUnits })
  await authorize()
  const outcome = finished ? summary(input, progress) : pending(input, progress)
  await ledger.save(lease, progress, finished ? (progress.failure ? 'failed' : 'succeeded') : 'pending')
  return outcome
}
