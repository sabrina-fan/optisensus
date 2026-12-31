import { AsyncLocalStorage } from 'node:async_hooks'
type ModelReceipt = { invocationId: string; status: string; usage: unknown }
export function rememberModelReceipt(receipt: ModelReceipt) {
  const job = current.getStore()
  if (job) job.receipts.push(receipt)
}
export function stoppedRender() {
  const receipts = current.getStore()?.receipts ?? []
  return {
    stage: 'stopped',
    modelReceipt: receipts.at(-1) ?? null,
    modelReceipts: receipts,
    errorMessage: '已停止自动出片，原素材已保留。',
  }
}
export type Execution = {
  owner: string
  runId: string
  draftId: string
  controller: AbortController
  committing: boolean
  receipts: ModelReceipt[]
  uncommitted: Map<string, () => Promise<void>>
}
export const current = new AsyncLocalStorage<Execution>()
export function creationSignal() {
  return current.getStore()?.controller.signal
}

export function creationTimeout(ms: number) {
  const signal = creationSignal()
  const timeout = AbortSignal.timeout(ms)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

export function checkCreation() {
  creationSignal()?.throwIfAborted()
}

// 最终提交与停止请求在同一事件循环内互斥。提交开始后不再受理停止。
export function commitCreation() {
  checkCreation()
  const job = current.getStore()
  if (job) job.committing = true
}

export function endCreationError(error: unknown): unknown {
  const job = current.getStore()
  if (!job) return error
  job.committing = true
  return job.controller.signal.aborted ? job.controller.signal.reason : error
}
