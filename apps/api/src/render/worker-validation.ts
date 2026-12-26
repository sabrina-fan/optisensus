import { isRenderErrorCode, renderFail, type RenderErrorCode } from './errors.ts'
import { assertSandboxEnv } from './sandbox-policy.ts'
import type { SandboxToolRole } from './sandbox-config.ts'
import type { SandboxMount } from './sandbox-types.ts'
import { DEFAULT_MAX_OUTPUT_BYTES } from './sandbox-capture.ts'
import { createContainerName } from './sandbox-docker.ts'
import {
  MAX_PROTOCOL_LINE_BYTES,
  WORKER_PROTOCOL_VERSION,
  invalidWorkerRequest,
  type WorkerCommandRequest,
  type WorkerStreamRequest,
} from './worker-protocol.ts'
import { validateArgs, validateMounts } from './worker-mount-validation.ts'
import type { RenderWorkerConfig } from './worker-config.ts'

const REQUEST_ID_PATTERN = /^[0-9a-f]{8,64}$/u
const JOB_ID_PATTERN = /^[0-9a-f]{8,64}$/u
const MAX_LABEL_CHARS = 200
const MAX_ENV_VALUE_CHARS = 4096
const CONTROL_CHARS = /[\0\r\n]/u

const KNOWN_ROLES: ReadonlySet<string> = new Set(['ffmpeg', 'ffprobe', 'chromium', 'shell'])

const COMMON_KEYS: ReadonlySet<string> = new Set([
  'type',
  'protocol',
  'requestId',
  'jobId',
  'toolRole',
  'args',
  'mounts',
  'env',
  'timeoutMs',
  'label',
])

const COMMAND_KEYS: ReadonlySet<string> = new Set([
  ...COMMON_KEYS,
  'maxOutputBytes',
  'missingCode',
  'timeoutCode',
  'failureCode',
])

type ValidatedBase = {
  requestId: string
  jobId: string
  containerName: string
  toolRole: SandboxToolRole
  args: string[]
  mounts: SandboxMount[]
  timeoutMs: number
  label: string
  maxOutputBytes: number
  missingCode?: RenderErrorCode
  timeoutCode?: RenderErrorCode
  failureCode?: RenderErrorCode
}

export type ValidatedWorkerRequest =
  | ({ kind: 'command' } & ValidatedBase)
  | ({ kind: 'stream' } & Omit<
      ValidatedBase,
      'maxOutputBytes' | 'missingCode' | 'timeoutCode' | 'failureCode'
    >)

type RawRecord = Record<string, unknown>

function isRecord(value: unknown): value is RawRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function badRequest(detail: string): never {
  return invalidWorkerRequest(detail, '渲染工作进程请求格式不合法')
}

function rejectUnknownKeys(record: RawRecord, allowed: ReadonlySet<string>): void {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key) || key === 'command') badRequest(`WORKER_REQUEST:${key}`)
  }
}

function validateEnv(raw: unknown): Readonly<Record<string, string>> {
  if (!isRecord(raw)) badRequest('WORKER_REQUEST:env')
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== 'string') {
      renderFail('RENDER_ENV_FORBIDDEN', `沙箱环境变量值不合法：${key}`, `ENV_VALUE:${key}`)
    }
    if (value.length > MAX_ENV_VALUE_CHARS) {
      renderFail('RENDER_ENV_FORBIDDEN', `沙箱环境变量值过长：${key}`, `ENV_VALUE:${key}`)
    }
    env[key] = value
  }
  assertSandboxEnv(env)
  return env
}

function codeField(record: RawRecord, key: string): RenderErrorCode | undefined {
  const value = record[key]
  if (value === undefined) return undefined
  if (!isRenderErrorCode(value)) badRequest(`WORKER_REQUEST:${key}`)
  return value
}

function stringField(record: RawRecord, key: string, pattern?: RegExp): string {
  const value = record[key]
  if (typeof value !== 'string' || value.length === 0) badRequest(`WORKER_REQUEST:${key}`)
  if (pattern !== undefined && !pattern.test(value)) badRequest(`WORKER_REQUEST:${key}`)
  return value
}

function labelField(record: RawRecord): string {
  const label = record.label
  if (
    typeof label !== 'string' ||
    label.length === 0 ||
    label.length > MAX_LABEL_CHARS ||
    CONTROL_CHARS.test(label)
  ) {
    badRequest('WORKER_REQUEST:label')
  }
  return label
}

function timeoutField(record: RawRecord, config: RenderWorkerConfig): number {
  const timeoutMs = record.timeoutMs
  if (typeof timeoutMs !== 'number' || !Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    badRequest('WORKER_REQUEST:timeoutMs')
  }
  if (timeoutMs > config.maxTimeoutMs) {
    renderFail('RENDER_SANDBOX_UNAVAILABLE', '渲染超时设置超过工作进程上限', 'WORKER_TIMEOUT_LIMIT')
  }
  return timeoutMs
}

function outputBytesField(record: RawRecord, config: RenderWorkerConfig): number {
  const value = record.maxOutputBytes
  if (value === undefined) return Math.min(DEFAULT_MAX_OUTPUT_BYTES, config.maxOutputBytes)
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    badRequest('WORKER_REQUEST:maxOutputBytes')
  }
  if (value > config.maxOutputBytes) {
    renderFail('RENDER_SANDBOX_UNAVAILABLE', '渲染输出上限超过工作进程限制', 'WORKER_OUTPUT_LIMIT')
  }
  return value
}

function roleField(record: RawRecord, config: RenderWorkerConfig, stream: boolean): SandboxToolRole {
  const raw = record.toolRole
  if (typeof raw !== 'string' || !KNOWN_ROLES.has(raw)) {
    renderFail('RENDER_SANDBOX_UNAVAILABLE', '容器沙箱拒绝未声明工具角色', `WORKER_TOOL:${String(raw)}`)
  }
  if (raw === 'shell' && !config.allowShell) {
    renderFail('RENDER_SANDBOX_UNAVAILABLE', '容器沙箱禁止 shell 角色', 'WORKER_TOOL:shell')
  }
  if (stream && raw !== 'chromium') {
    renderFail('RENDER_SANDBOX_UNAVAILABLE', '容器流式通道仅允许 Chromium', `WORKER_STREAM_TOOL:${raw}`)
  }
  return raw as SandboxToolRole
}

type Envelope = {
  stream: boolean
  requestId: string
  jobId: string
  toolRole: SandboxToolRole
}

function parseEnvelope(raw: RawRecord, config: RenderWorkerConfig): Envelope {
  const requestType = raw.type
  if (requestType !== 'command' && requestType !== 'stream') badRequest('WORKER_REQUEST:type')
  if (raw.protocol !== WORKER_PROTOCOL_VERSION) {
    renderFail('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程协议版本不兼容', 'WORKER_PROTOCOL')
  }
  rejectUnknownKeys(raw, requestType === 'command' ? COMMAND_KEYS : COMMON_KEYS)
  const requestId = stringField(raw, 'requestId', REQUEST_ID_PATTERN)
  const jobId = stringField(raw, 'jobId', JOB_ID_PATTERN)
  const stream = requestType === 'stream'
  const toolRole = roleField(raw, config, stream)
  return { stream, requestId, jobId, toolRole }
}

function assertChromiumProfile(toolRole: SandboxToolRole, mounts: readonly SandboxMount[]): void {
  if (
    toolRole === 'chromium' &&
    !mounts.some((mount) => mount.sandboxPath === '/work/profile' && !mount.readOnly)
  ) {
    renderFail('RENDER_PATH_FORBIDDEN', 'Chromium 缺少 profile 挂载', 'MOUNT:/work/profile')
  }
}

function commandResult(
  raw: RawRecord,
  config: RenderWorkerConfig,
  base: Omit<ValidatedBase, 'maxOutputBytes' | 'missingCode' | 'timeoutCode' | 'failureCode'>,
): ValidatedWorkerRequest {
  const missingCode = codeField(raw, 'missingCode')
  const timeoutCode = codeField(raw, 'timeoutCode')
  const failureCode = codeField(raw, 'failureCode')
  return {
    kind: 'command',
    ...base,
    maxOutputBytes: outputBytesField(raw, config),
    ...(missingCode === undefined ? {} : { missingCode }),
    ...(timeoutCode === undefined ? {} : { timeoutCode }),
    ...(failureCode === undefined ? {} : { failureCode }),
  }
}

export async function validateWorkerRequest(
  raw: unknown,
  config: RenderWorkerConfig,
  realWorkRoot: string,
  realStateDir: string,
): Promise<ValidatedWorkerRequest> {
  if (!isRecord(raw)) badRequest('WORKER_REQUEST:shape')
  const { stream, requestId, jobId, toolRole } = parseEnvelope(raw, config)
  const mounts = await validateMounts(raw.mounts, config, realWorkRoot, realStateDir)
  assertChromiumProfile(toolRole, mounts)
  const args = validateArgs(raw.args, toolRole, mounts, config.allowShell)
  validateEnv(raw.env)
  const timeoutMs = timeoutField(raw, config)
  const label = labelField(raw)
  const base = {
    requestId,
    jobId,
    containerName: createContainerName(jobId),
    toolRole,
    args,
    mounts,
    timeoutMs,
    label,
  }
  return stream ? { kind: 'stream', ...base } : commandResult(raw, config, base)
}

export function isWorkerProtocolLine(line: string): boolean {
  return Buffer.byteLength(line, 'utf8') <= MAX_PROTOCOL_LINE_BYTES
}

export type ParsedClientMessage =
  | { kind: 'request'; request: WorkerCommandRequest | WorkerStreamRequest }
  | { kind: 'stdin'; requestId: string; data: string }
  | { kind: 'close-stdin'; requestId: string }
  | { kind: 'cancel'; requestId: string }

function parseControlMessage(parsed: RawRecord): ParsedClientMessage {
  if (parsed.type === 'stdin') {
    if (typeof parsed.requestId !== 'string' || typeof parsed.data !== 'string') {
      badRequest('WORKER_REQUEST:stdin')
    }
    return { kind: 'stdin', requestId: parsed.requestId, data: parsed.data }
  }
  if (parsed.type === 'close-stdin' || parsed.type === 'cancel') {
    if (typeof parsed.requestId !== 'string') badRequest('WORKER_REQUEST:cancel')
    return { kind: parsed.type, requestId: parsed.requestId }
  }
  return badRequest('WORKER_REQUEST:type')
}

export function parseClientMessage(line: string): ParsedClientMessage {
  let parsed: unknown
  try {
    parsed = JSON.parse(line) as unknown
  } catch {
    return invalidWorkerRequest('WORKER_PROTOCOL:json', '渲染工作进程消息无法解析')
  }
  if (!isRecord(parsed)) badRequest('WORKER_REQUEST:shape')
  if (parsed.type === 'command' || parsed.type === 'stream') {
    return { kind: 'request', request: parsed as unknown as WorkerCommandRequest | WorkerStreamRequest }
  }
  return parseControlMessage(parsed)
}
