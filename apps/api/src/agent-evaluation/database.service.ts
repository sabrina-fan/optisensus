import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { accessFail } from '../access-policy.js'
import {
  connectEvaluationStore,
  type EvaluationMetricScope,
  type EvaluationMetrics,
  type EvaluationStore,
} from '../agent-evaluation-store/index.js'
import { IdentityService } from '../identity.service.js'

const EMPTY_METRICS: EvaluationMetrics = {
  batches: 0,
  cases: 0,
  records: 0,
  completed: 0,
  failed: 0,
  pendingExport: 0,
  exported: 0,
  reviewed: 0,
}

@Injectable()
export class AgentEvaluationDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<EvaluationStore> | undefined
  private storeUrl: string | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async tryStore(): Promise<EvaluationStore | null> {
    const { observabilityUrl } = this.identity.accessDatabaseUrls()
    if (!observabilityUrl) return null
    if (this.storePromise === undefined || this.storeUrl !== observabilityUrl) {
      this.storeUrl = observabilityUrl
      this.storePromise = connectEvaluationStore(observabilityUrl).catch((error: unknown) => {
        this.storePromise = undefined
        throw error
      })
    }
    return this.storePromise
  }

  async store(): Promise<EvaluationStore> {
    const store = await this.tryStore()
    if (!store) {
      accessFail(
        'AGENT_EVALUATION_NOT_CONFIGURED',
        'Agent 评测服务未配置数据库连接',
        503,
        'agent_evaluation_not_configured',
      )
    }
    return store
  }

  async metrics(scope: EvaluationMetricScope): Promise<EvaluationMetrics> {
    try {
      const store = await this.tryStore()
      if (!store) return EMPTY_METRICS
      return await store.metrics(scope)
    } catch {
      return EMPTY_METRICS
    }
  }

  async onModuleDestroy(): Promise<void> {
    const pending = this.storePromise
    this.storePromise = undefined
    this.storeUrl = undefined
    if (!pending) return
    try {
      await (await pending).disconnect()
    } catch {
      // 初始化失败时连接尚未建立。
    }
  }
}
