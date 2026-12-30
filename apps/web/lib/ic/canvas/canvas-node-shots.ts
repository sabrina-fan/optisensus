import { asRecord } from '../../identity-client.ts'

export type Shot = { prompt: string; durationSec: number }
type Meta = Record<string, unknown>
export function shotLimits(profile: unknown) {
  const config = asRecord(asRecord(profile)?.generation)
  return asRecord(asRecord(config?.videoControls)?.shots)
}
export function readShots(raw: unknown): Shot[] {
  if (!Array.isArray(raw)) throw Error('分镜格式无效')
  return raw.map((item: unknown, i) => {
    const row = asRecord(item)
    if (
      !row ||
      Object.keys(row).length !== 2 ||
      typeof row.prompt !== 'string' ||
      typeof row.durationSec !== 'number'
    )
      throw Error('第 ' + (i + 1) + ' 镜缺少提示词或时长')
    return { prompt: row.prompt, durationSec: row.durationSec }
  })
}
export function shotTotal(shots: Shot[], limits: Meta) {
  if (!shots.length || shots.length > Number(limits.maxCount))
    throw Error('最多编排 ' + Number(limits.maxCount) + ' 个镜头')
  let sum = 0
  for (const [i, row] of shots.entries()) {
    const name = '第 ' + (i + 1) + ' 镜'
    if (!row.prompt.trim()) throw Error(name + '需要提示词')
    const d = row.durationSec
    if (!Number.isSafeInteger(d) || d < Number(limits.minDurationSec) || d > Number(limits.maxDurationSec))
      throw Error(name + '时长超限')
    sum += d
  }
  if (sum > Number(limits.maxTotalDurationSec))
    throw Error('总时长超过 ' + Number(limits.maxTotalDurationSec) + ' 秒')
  return sum
}
export function referenceMode(refs: readonly { role: string }[]) {
  const first = refs.some((r) => r.role === 'first_frame')
  const last = refs.some((r) => r.role === 'last_frame')
  if (!first && !last) return refs.length ? 'multimodal2video' : 'text2video'
  return !first || refs.length !== (last ? 2 : 1) ? '' : last ? 'frames2video' : 'image2video'
}
export function shotRequest(
  meta: Meta,
  profile: unknown,
  refs: readonly { role: string }[],
  parameters: Meta,
) {
  if (meta.shots === undefined) return {}
  const limits = shotLimits(profile)
  if (!limits || !Array.isArray(limits.modes) || !limits.modes.includes(referenceMode(refs)))
    throw Error('当前模型或参考模式不支持分镜')
  const shots = readShots(meta.shots)
  const sum = shotTotal(shots, limits)
  if (meta.seconds !== undefined && Number(meta.seconds) !== sum) throw Error('节点时长与分镜总时长不一致')
  parameters.durationSec = sum
  return { shots }
}
