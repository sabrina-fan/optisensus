import { randomUUID } from 'node:crypto'
import type { ReferenceStore } from '../reference-store.js'
import type { ReferenceAnalysisRecord, ReferenceFrame, ReferenceSource } from './types.js'
import { ReferenceError } from './errors.js'

// 按原单续用派给模型的帧版本，避免重试时同一请求对应不同的输入摘要。
type Progress = {
  token: string
  expiresAt: number
  captures: Record<string, ReferenceFrame>
}
type PendingSource = ReferenceSource & { visionRun?: Progress }
const leaseMs = 120_000

function busy(): never {
  throw new ReferenceError('CY_REFERENCE_FRAME_BUSY', '原单正在分析，请稍后按原单重试')
}

type Pending = ReferenceAnalysisRecord & { source: PendingSource }

export function isStudyComplete(record: ReferenceAnalysisRecord) {
  return record.frames.length > 0
}

export class VisionRun {
  private token = randomUUID()
  private captures: Progress['captures'] = {}
  private pending?: Pending
  private readonly store: ReferenceStore

  constructor(store: ReferenceStore) {
    this.store = store
  }

  async acquire(entry: Pending, existing: Pending | null) {
    if (existing) {
      const current = existing.source.visionRun
      if (!current || current.expiresAt > Date.now()) busy()
      this.pending = { ...entry, id: existing.id }
      this.captures = current.captures
      await this.renew(current.token)
      return
    }
    this.pending = entry
    try {
      await this.store.createAnalysis(this.snapshot(this.token, Date.now() + leaseMs))
    } catch (error) {
      if (await this.store.findAnalysisByRequestKey(entry.scope, entry.requestKey)) busy()
      throw error
    }
  }

  private snapshot(token: string, expiresAt: number): Pending {
    const row = this.pending
    if (!row) busy()
    const visionRun = { token, expiresAt, captures: this.captures }
    return { ...row, source: { ...row.source, visionRun } }
  }

  private async renew(owner: string = this.token, expiresAt = Date.now() + leaseMs) {
    const token = randomUUID()
    if (!(await this.store.replaceVision(this.snapshot(token, expiresAt), owner))) busy()
    this.token = token
  }

  async capture(key: string, extract: () => Promise<ReferenceFrame>) {
    const saved = this.captures[key]
    if (saved) return saved
    const frame = await extract()
    this.captures[key] = frame
    await this.renew()
    return frame
  }

  async publish(result: ReferenceAnalysisRecord) {
    if (!(await this.store.replaceVision(result, this.token))) busy()
  }

  async suspend() {
    await this.renew(this.token, 0)
  }
}

// 同进程的相同请求等待首个请求完成，再按各自授权读结果。跨进程依赖数据库唯一键与租约。
const active = new Map<string, Promise<unknown>>()

export async function withVisionOrder<T>(key: string, run: () => Promise<T>): Promise<T> {
  const executing = active.get(key)
  if (executing) {
    await executing
    return run()
  }
  const task = run()
  active.set(key, task)
  try {
    return await task
  } finally {
    active.delete(key)
  }
}
