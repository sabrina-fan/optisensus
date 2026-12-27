import { isIdentifier } from './access-policy.js'
import { canonicalJson, sha256Hex } from './mp-003-contract.js'
import { TaskError } from './task-policy.js'
import type { TaskRecord, TaskScope } from './task-records.js'

const deriveOperation = 'canvas.derive' as const
type Request = {
  expectedVersion: number
  sourceNodeId: string
  operation: string
  startMs?: number
  endMs?: number
}
type Identity = { scope: TaskScope; userId: string; requestJson: Request }
export type CanvasDeriveInput = Identity & {
  taskId: string
  intentKey: string
  digest: string
  traceId: string
  now: Date
  source: { assetId: string; versionId: string; sha256: string; byteSize: number; objectVersion: string }
}

function invalid(): never {
  throw new TaskError('INVALID_INPUT', '画布派生请求或来源不合法')
}

function milliseconds(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function checkedRequest(request: Request) {
  const { expectedVersion, sourceNodeId, operation, startMs, endMs } = request
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1 || !isIdentifier(sourceNodeId)) invalid()
  const core = { expectedVersion, sourceNodeId, operation }
  if (operation === 'audio-extract') return core
  if (operation !== 'audio-trim' && operation !== 'video-trim') invalid()
  if (!milliseconds(startMs) || !milliseconds(endMs) || endMs <= startMs) invalid()
  return { ...core, startMs, endMs }
}

export function canvasDeriveDigest({ scope, userId, requestJson }: Identity): string {
  const { workspaceId, ownerNamespace, workbench, projectId } = scope
  const request = checkedRequest(requestJson)
  if (Object.keys(requestJson).some((k) => !Object.hasOwn(request, k))) invalid()
  return sha256Hex(
    canonicalJson({ workspaceId, ownerNamespace, workbench, canvasId: projectId, userId, ...request }),
  )
}

export function deriveWrite(input: CanvasDeriveInput) {
  const { scope, source, userId, intentKey, taskId, traceId, now } = input
  if (
    scope.workbench !== 'ic' ||
    ![
      scope.workspaceId,
      scope.ownerNamespace,
      scope.projectId,
      userId,
      taskId,
      traceId,
      source.assetId,
      source.versionId,
    ].every(isIdentifier)
  )
    invalid()
  if (
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu.test(intentKey) ||
    !/^[a-f0-9]{64}$/u.test(source.sha256) ||
    !Number.isSafeInteger(source.byteSize) ||
    source.byteSize <= 0 ||
    typeof source.objectVersion !== 'string' ||
    !/^[a-zA-Z0-9.:_+=-]{1,512}$/u.test(source.objectVersion) ||
    input.digest !== canvasDeriveDigest(input)
  )
    invalid()
  return {
    ...input,
    request: {
      taskKind: 'canvas_derive',
      operation: deriveOperation,
      requiresApproval: false,
      retryPolicy: { maxAttempts: 1 },
      source: { ...source, authorizationExpiresAt: now.toISOString() },
      requestJson: checkedRequest(input.requestJson),
    } as const,
  }
}

export function sameDerivation(task: TaskRecord, input: ReturnType<typeof deriveWrite>): boolean {
  const { source } = input.request
  return (
    task.taskKind === input.request.taskKind &&
    task.operation === deriveOperation &&
    task.createdByUserId === input.userId &&
    task.sourceAssetId === source.assetId &&
    task.sourceVersionId === source.versionId &&
    task.sourceSha256 === source.sha256 &&
    task.sourceObjectVersion === source.objectVersion &&
    task.sourceByteSize === source.byteSize
  )
}
