import { asRecord, readJsonRecord } from '../identity-client.ts'

export type BusinessApi = {
  ic: typeof import('./ic.ts')
  cy: typeof import('./cy.ts')
  jm: typeof import('./jm.ts')
  shared: typeof import('./shared.ts')
}

type Operation = (...args: never[]) => unknown
type CallableKeys<T> = { [K in keyof T]: T[K] extends Operation ? K : never }[keyof T]

export type BusinessOperation<
  D extends keyof BusinessApi,
  N extends keyof BusinessApi[D],
  K extends CallableKeys<BusinessApi[D][N]>,
> = BusinessApi[D][N][K]

export type BusinessArgs<F extends Operation> = Parameters<F>
export type BusinessReturn<F extends Operation> = ReturnType<F>
export type BusinessResult<F extends Operation> = Awaited<BusinessReturn<F>>

const failureKinds = ['error', 'cancelled', 'uncertain', 'rejected', 'redirect'] as const
type FailureResult = { ok: false } | { kind: (typeof failureKinds)[number] }
type WithoutStandalone<T, F> = T extends F ? (keyof T extends keyof F ? never : T) : T
type SuccessResult<T> = WithoutStandalone<
  WithoutStandalone<Exclude<T, FailureResult>, { error: string }>,
  { busy: true }
>

export type BusinessError<T = unknown> = {
  kind: 'version-conflict' | 'price-conflict' | 'cancelled' | 'uncertain' | 'rejected'
  /** 须核对原请求或原单。false 也不代表可以自动重试。 */
  checkOriginal: boolean
  code?: string
  status?: number
  message: string
} & (
  | { source: 'thrown'; raw: unknown }
  | { source: 'response'; raw: Response }
  | { source: 'result'; raw: T }
)

export type BusinessOutcome<T> =
  | { ok: true; value: SuccessResult<T> }
  | { ok: false; error: BusinessError<T> }

const provisionalStatuses: ReadonlySet<unknown> = new Set(['uncertain', 'unknown', 'recovering'])
const originalCheckCodes: ReadonlySet<unknown> = new Set([
  'JM_GENERATION_CONFLICT',
  'PROJECT_CREATE_CONFLICT',
  'PROJECT_CREATE_DELETED',
])
const codeKinds = [
  [/(?:^|_)(?:ABORTED|ABORT_ERR|CANCELLED)$/u, 'cancelled'],
  [/(?:^|_)PRICE_(?:CHANGED|VERSION_CONFLICT|VERSION_MISMATCH)$/u, 'price-conflict'],
  [/(?:^|_)VERSION_(?:CONFLICT|MISMATCH)$/u, 'version-conflict'],
  [
    /(?:^|_)(?:UNCERTAIN|RECEIPT_UNKNOWN|RESULT_UNKNOWN|INVOCATION_UNKNOWN|TIMEOUT|RESPONSE_INVALID)$/u,
    'uncertain',
  ],
] as const satisfies readonly (readonly [RegExp, BusinessError['kind']])[]

function unconfirmed(status: unknown) {
  return provisionalStatuses.has(status)
}

function isCancelled(data: Record<string, unknown> | undefined) {
  return data?.name === 'AbortError' || data?.kind === 'cancelled' || data?.status === 'cancelled'
}

function isUnconfirmedReceipt(data: Record<string, unknown> | undefined) {
  return unconfirmed(data?.status) || data?.kind === 'uncertain' || data?.uncertain === true
}

function kindForCode(code: unknown): BusinessError['kind'] | undefined {
  if (typeof code !== 'string') return undefined
  if (code === 'JM_TASK_CONFLICT') return 'version-conflict'
  if (code === 'JM_TASK_VERSION_INVALID') return 'rejected'
  for (const [pattern, kind] of codeKinds) if (pattern.test(code)) return kind
  return undefined
}

function isServerFailure(status: unknown) {
  return typeof status === 'number' && status >= 500
}

function isSuccessOrMissingStatus(status: unknown) {
  if (status === undefined) return true
  return typeof status === 'number' && status >= 200 && status < 300
}

function hasTransportSignal(data: Record<string, unknown> | undefined) {
  return (
    data?.name === 'TimeoutError' ||
    data?.name === 'TypeError' ||
    data?.kind === 'timeout' ||
    data?.kind === 'network'
  )
}

function isInvalidResponseSuccess(data: Record<string, unknown> | undefined, status: unknown) {
  return data?.kind === 'invalid-response' && isSuccessOrMissingStatus(status)
}

function isUncertainTransport(data: Record<string, unknown> | undefined, status: unknown) {
  if (status === 0 || status === 408) return true
  if (isInvalidResponseSuccess(data, status)) return true
  if (isServerFailure(status)) return true
  return hasTransportSignal(data)
}

function failureKind(
  data: Record<string, unknown> | undefined,
  code: unknown,
  status: unknown,
): BusinessError['kind'] {
  if (isCancelled(data)) return 'cancelled'
  if (isUnconfirmedReceipt(data)) return 'uncertain'
  const byCode = kindForCode(code)
  if (byCode !== undefined) return byCode
  return isUncertainTransport(data, status) ? 'uncertain' : 'rejected'
}

function statusOf(
  httpStatus: number | undefined,
  data: Record<string, unknown> | undefined,
  detail?: Record<string, unknown>,
) {
  if (httpStatus !== undefined) return httpStatus
  if (typeof data?.status === 'number') return data.status
  return detail?.status
}

function detailOf(data: Record<string, unknown> | undefined) {
  return asRecord(data?.error)
}

function codeOf(data: Record<string, unknown> | undefined, detail: Record<string, unknown> | undefined) {
  return detail?.code ?? data?.code ?? data?.errorCode
}

function messageOf(
  raw: unknown,
  data: Record<string, unknown> | undefined,
  detail: Record<string, unknown> | undefined,
) {
  return detail?.message ?? data?.message ?? data?.errorMessage ?? data?.error ?? raw
}

function sourceOf(data: Record<string, unknown> | undefined, detail: Record<string, unknown> | undefined) {
  return data?.kind === 'error' ? detail : data
}

function errorDescription(kind: BusinessError['kind'], code: unknown, status: unknown, message: unknown) {
  return {
    kind,
    checkOriginal: kind === 'uncertain' || originalCheckCodes.has(code),
    ...(typeof code === 'string' ? { code } : {}),
    ...(typeof status === 'number' ? { status } : {}),
    message: typeof message === 'string' ? message : '请求失败',
  }
}

function describe(raw: unknown, httpStatus?: number) {
  const data = asRecord(raw)
  const detail = detailOf(data)
  const code = codeOf(data, detail)
  const status = statusOf(httpStatus, data, detail)
  const message = messageOf(raw, data, detail)
  const kind = failureKind(sourceOf(data, detail), code, status)
  return errorDescription(kind, code, status, message)
}

/** catch 边界只读元数据，保留异常身份和 Response 流。 */
export function normalizeBusinessError(raw: unknown): BusinessError {
  if (raw instanceof Response) return { ...describe(raw), source: 'response', raw }
  return { ...describe(failedResult(raw) ?? raw), source: 'thrown', raw }
}

async function responseError(raw: Response): Promise<BusinessError> {
  const payload = raw.bodyUsed || raw.body?.locked ? undefined : await readJsonRecord(raw.clone())
  return { ...describe(payload, raw.status), source: 'response', raw }
}

function failedResponse(value: unknown): value is Response {
  return value instanceof Response && !value.ok
}

function singleFieldFailure(value: unknown): string | undefined {
  const result = asRecord(value)
  if (!result) return undefined
  const hasError = typeof result.error === 'string'
  const hasBusy = hasError ? false : result.busy === true
  if (!hasError && !hasBusy) return undefined
  if (Object.keys(result).length !== 1) return undefined
  return typeof result.error === 'string' ? result.error : '请求处理中，请等待原请求完成。'
}

/** 只执行一次。成功保留客户端返回值，失败保留完整回执。 */
export function runBusinessCall<T>(call: () => T): Promise<BusinessOutcome<Awaited<T>>>
export async function runBusinessCall(call: () => unknown): Promise<BusinessOutcome<unknown>> {
  let value: unknown
  try {
    value = await call()
  } catch (raw) {
    return {
      ok: false,
      error: raw instanceof Response ? await responseError(raw) : normalizeBusinessError(raw),
    }
  }
  if (failedResponse(value)) return { ok: false, error: await responseError(value) }
  // 建项意图只返回单字段提示，已丢失 HTTP 状态，不能从文案反推是否写入。
  const message = singleFieldFailure(value)
  if (message !== undefined) {
    return {
      ok: false,
      error: { kind: 'rejected', source: 'result', checkOriginal: true, message, raw: value },
    }
  }
  const failure = failedResult(value)
  if (failure) return { ok: false, error: { ...describe(failure), source: 'result', raw: value } }
  return { ok: true, value }
}

function isFailureShape(result: Record<string, unknown>) {
  return result.ok === false || result.uncertain === true || failureKinds.some((kind) => kind === result.kind)
}

// Shared 对账与 CY 取帧分别包装单个任务。列表、用量和素材数据保持原样。
function wrappedTask(result: Record<string, unknown>) {
  const data = asRecord(result.data)
  if (!data) return undefined
  if (result.kind === 'data' && typeof data.sourceObjectVersion === 'string') return data
  const job = asRecord(data.job)
  return result.ok === true && typeof job?.jobId === 'string' ? job : undefined
}

function receiptOf(result: Record<string, unknown>) {
  for (const key of ['attempt', 'task', 'invocation'] as const) {
    const receipt = asRecord(result[key])
    if (receipt) return receipt
  }
  return wrappedTask(result) ?? result
}

function failedResult(value: unknown) {
  const result = asRecord(value)
  if (!result) return undefined
  if (isFailureShape(result)) return result
  // IC 图片、JM 生成和视频调用可能在 HTTP 成功时返回未确认回执。
  const receipt = receiptOf(result)
  if (unconfirmed(receipt.status)) return receipt
  // 图片客户端将仍可查单的 unknown 调用显示为 pending，宿主仍须核对原单。
  const invocation = asRecord(receipt.invocation)
  if (receipt.status === 'pending' && invocation?.status === 'unknown') return invocation
  if (receipt !== result && (receipt.status === 'failed' || receipt.status === 'cancelled')) return receipt
  return undefined
}
