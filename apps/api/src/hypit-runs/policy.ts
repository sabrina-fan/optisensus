import { accessFail, isIdentifier } from '../access-policy.js'
import { isRecord } from '../mp-005-contract-base.js'
import { privateBuildRuntimeReady } from '../hypit/private-build.js'
import type { Run, SourceRequest } from './types.js'

export function fail(code: string, message: string, status = 409): never {
  return accessFail(code, message, status, code.toLowerCase())
}
export function invalid(): never {
  return fail('HYPIT_INPUT_INVALID', '构建参数无效', 400)
}
export function denied(): never {
  return fail('HYPIT_FORBIDDEN', '工程或素材授权无效', 403)
}
export function stale(): never {
  return fail('HYPIT_STALE', '画布、构建状态或授权版本已变化，请重新核对')
}
export function missing(): never {
  return fail('HYPIT_RUN_NOT_FOUND', '构建单不存在或无权访问', 404)
}
export function fields(input: unknown, keys: string[]) {
  if (
    !isRecord(input) ||
    Object.keys(input).length !== keys.length ||
    keys.some((k) => !Object.hasOwn(input, k))
  )
    invalid()
  return input
}
export function id(value: unknown) {
  return isIdentifier(value) ? value : invalid()
}
export function positive(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : invalid()
}
export function parseSource(body: unknown): SourceRequest {
  const r = fields(body, ['canvasId', 'expectedVersion', 'proposalTurnKey', 'images'])
  if (!Array.isArray(r.images) || r.images.length > 8) invalid()
  const images = r.images.map((i: unknown) => {
    const item = fields(i, ['name', 'nodeId'])
    const name = id(item.name)
    if (!/^[\w-]+\.(png|jpe?g)$/u.test(name)) invalid()
    return { name, nodeId: id(item.nodeId) }
  })
  if (new Set(images.map((i) => i.name)).size !== images.length) invalid()
  return {
    canvasId: id(r.canvasId),
    expectedVersion: positive(r.expectedVersion),
    proposalTurnKey: id(r.proposalTurnKey),
    images,
  }
}

export function localUrl(raw: string) {
  if (!URL.canParse(raw)) return false
  const url = new URL(raw)
  return (
    !url.username &&
    !url.password &&
    url.hostname === '127.0.0.1' &&
    ['http:', 'https:'].includes(url.protocol)
  )
}
export function blocked() {
  const env = process.env
  if (
    env.OPTISENSUS_HYPIT_LICENSE !== 'internal-synthetic' ||
    env.OPTISENSUS_SERVICE_JWT_ENVIRONMENT !== 'test' ||
    env.OPTISENSUS_API_HOST !== '127.0.0.1'
  )
    return 'HYPIT_LICENSE_BLOCKED'
  if (env.OPTISENSUS_HYPIT_PRICE !== 'internal-no-charge') return 'HYPIT_PRICE_UNKNOWN'
  if (
    !localUrl(env.TC_PLATFORM_BASE_URL ?? '') ||
    !/^sha256:[a-f0-9]{64}$/u.test(env.OPTISENSUS_RENDER_SANDBOX_IMAGE ?? '') ||
    !privateBuildRuntimeReady()
  )
    return 'HYPIT_RUNTIME_UNAVAILABLE'
  return null
}
export function requireExecution() {
  const code = blocked()
  if (code) fail(code, '构建许可、内部核价或隔离环境未就绪', 503)
}

export function draftView(run: Run) {
  const { target, width, height, frameRate, frameCount, durationSeconds } = run.snapshot.plan
  const staleSnapshot =
    run.snapshot.image !== process.env.OPTISENSUS_RENDER_SANDBOX_IMAGE ||
    run.snapshot.license !== 'internal-synthetic' ||
    run.snapshot.price !== 'internal-no-charge'
  const blockedCode = blocked() ?? (staleSnapshot ? 'HYPIT_STALE' : null)
  return {
    draftId: run.id,
    canvasId: run.canvasId,
    canvasVersion: run.snapshot.source.expectedVersion,
    snapshotSha256: run.snapshotSha256,
    target,
    width,
    height,
    frameRate,
    frameCount,
    durationSeconds,
    blockedCode,
    canSubmit: !blockedCode && run.state === 'prepared' && run.expiresAt.getTime() > Date.now(),
    expiresAt: run.expiresAt.toISOString(),
  }
}
export function view(run: Run) {
  const { state, code, revision, attempt } = run
  return {
    ...draftView(run),
    runId: run.id,
    state,
    revision,
    attempt,
    code,
    message: code
      ? state === 'reconcile_required'
        ? '原单待核对，请勿重复提交'
        : '构建未完成，请核对工程与授权'
      : null,
    createdAt: run.createdAt.toISOString(),
    updatedAt: run.updatedAt.toISOString(),
    output: state === 'succeeded' ? run.output : null,
  }
}
