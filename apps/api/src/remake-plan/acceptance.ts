import { randomUUID } from 'node:crypto'
import type { RemakePlanStore } from './store-types.ts'
import { RemakePlanError } from './errors.ts'
import type { RemakePlanRecord, RemakePlanVersionRecord, RemakePlanHttpScope, Acceptance } from './types.ts'

export function busy(): never {
  throw new RemakePlanError('REMAKE_PLAN_ANALYSIS_CONFLICT', '分析任务正在处理或已变更')
}

export function conflict(): never {
  throw new RemakePlanError('REMAKE_PLAN_REQUEST_CONFLICT', '请求标识与已有复刻计划冲突')
}

type Store = Pick<RemakePlanStore, 'reserve' | 'checkpoint' | 'finish' | 'discard'>

function lease() {
  return Date.now() + 120_000
}

export class AnalysisWork {
  readonly plan: RemakePlanRecord
  readonly state: Acceptance
  private readonly store: Store
  private constructor(plan: RemakePlanRecord, state: Acceptance, store: Store) {
    if (!state.speechKey && (state.speechRequest || state.analysisId)) conflict()
    this.plan = plan
    this.state = state
    this.store = store
  }

  static async acquire(
    store: Store,
    plan: RemakePlanRecord,
    actor: RemakePlanHttpScope,
    hash: string,
    fresh = false,
  ) {
    const prior = plan.acceptance
    if (prior && (prior.hash !== hash || prior.actor !== actor.userId)) conflict()
    if (prior && prior.leaseUntil > Date.now()) busy()
    const state: Acceptance = {
      ...(prior ?? {
        initial: fresh,
        previousStatus: plan.analysisStatus,
        actor: actor.userId,
        hash,
        ocr: [],
      }),
      token: randomUUID(),
      leaseUntil: lease(),
    }
    const work = new AnalysisWork(plan, state, store)
    await store.reserve(plan, state, fresh)
    return work
  }

  async checkpointSpeech(
    request: NonNullable<Acceptance['speechRequest']>,
    prepared: Acceptance['prepared'],
  ) {
    if (this.state.speechKey) conflict()
    this.state.speechKey = request.idempotencyKey
    this.state.speechRequest = request
    if (prepared) this.state.prepared = prepared
    await this.save()
  }

  async save() {
    this.state.leaseUntil = lease()
    await this.store.checkpoint(this.plan, this.state)
  }

  private committed = false

  async run<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn()
    } catch (error) {
      if (this.committed) throw error
      if (!this.state.ocr.length && !this.state.speechKey) {
        await this.store.discard(this.plan, this.state)
      } else {
        this.state.leaseUntil = 0
        await this.store.checkpoint(this.plan, this.state)
      }
      throw error
    }
  }

  async finish(version: RemakePlanVersionRecord, result: RemakePlanRecord) {
    await this.store.finish(this.plan, this.state.token, version, result)
    this.committed = true
  }
}
