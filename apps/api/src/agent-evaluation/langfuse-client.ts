import type { EvaluationExportConfig } from './config.js'

type EnabledConfig = Extract<EvaluationExportConfig, { enabled: true }>

export class LangfuseClientError extends Error {
  override readonly name = 'LangfuseClientError'

  constructor(readonly code: string) {
    super(code)
  }
}

type JsonRecord = Record<string, unknown>

type RequestResult = {
  readonly status: number
  readonly body: unknown
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseBody(text: string): unknown {
  if (text.length === 0) return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

function errorCodeOf(error: unknown): string {
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
    return 'LANGFUSE_TIMEOUT'
  }
  return 'LANGFUSE_NETWORK_ERROR'
}

export class LangfuseClient {
  private readonly authorization: string

  constructor(private readonly config: EnabledConfig) {
    this.authorization = `Basic ${Buffer.from(`${config.publicKey}:${config.secretKey}`).toString('base64')}`
  }

  private async request(
    method: 'GET' | 'POST',
    path: string,
    body?: JsonRecord,
    allowNotFound = false,
  ): Promise<RequestResult> {
    let response: Response
    try {
      response = await fetch(`${this.config.baseUrl}${path}`, {
        method,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: this.authorization,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: 'error',
        signal: AbortSignal.timeout(this.config.timeoutMs),
      })
    } catch (error) {
      throw new LangfuseClientError(errorCodeOf(error))
    }
    const text = await response.text().catch(() => '')
    if (allowNotFound && response.status === 404) return { status: 404, body: undefined }
    if (!response.ok) throw new LangfuseClientError(`LANGFUSE_HTTP_${response.status}`)
    return { status: response.status, body: parseBody(text) }
  }

  async ensureDataset(batchId: string): Promise<void> {
    await this.request('POST', '/api/public/v2/datasets', {
      name: 'optisensus-agent-evaluation',
      description: 'Optisensus Agent 评测脱敏样本',
      metadata: { batchId },
    })
  }

  async hasDatasetItem(recordId: string): Promise<boolean> {
    const result = await this.request(
      'GET',
      `/api/public/dataset-items/${encodeURIComponent(recordId)}`,
      undefined,
      true,
    )
    return result.status === 200
  }

  async createDatasetItem(payload: JsonRecord): Promise<void> {
    await this.request('POST', '/api/public/dataset-items', payload)
  }

  async observationIds(traceId: string): Promise<string[]> {
    const search = `?traceId=${encodeURIComponent(traceId)}&fields=core&limit=100`
    const result = await this.request('GET', `/api/public/v2/observations${search}`)
    if (!isRecord(result.body) || !Array.isArray(result.body.data)) return []
    const ids: string[] = []
    for (const entry of result.body.data) {
      if (isRecord(entry) && typeof entry.id === 'string') ids.push(entry.id)
    }
    return ids
  }

  async postOtel(payload: JsonRecord): Promise<void> {
    await this.request('POST', '/api/public/otel/v1/traces', payload)
  }

  async postScore(payload: JsonRecord): Promise<void> {
    await this.request('POST', '/api/public/scores', payload)
  }
}
