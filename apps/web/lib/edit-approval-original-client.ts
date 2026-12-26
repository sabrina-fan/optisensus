import type { EditReferenceInterval } from './edit-approval-types.ts'
import { referenceBasePath } from './reference-proposal-client.ts'
import { fetchReferenceOverview } from './reference-proposal-client.ts'
import { isRecord } from './edit-approval-parser-primitives.ts'

export type EditOriginalChoice = {
  id: string
  assetId: string
  versionId: string
  name: string
  fileName: string
  origin: '本项目' | '项目引用'
}

type Version = { versionId: string; fileName: string }
function version(value: unknown): Version | undefined {
  if (!isRecord(value) || typeof value.versionId !== 'string' || typeof value.fileName !== 'string')
    return undefined
  return { versionId: value.versionId, fileName: value.fileName }
}

async function json(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(path, {
    ...init,
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) throw new Error('原片或授权暂时不可用，请刷新列表')
  return response.json()
}

async function fetchDetail(assetsBase: string, assetId: string): Promise<unknown> {
  try {
    return await json(assetsBase + '/' + encodeURIComponent(assetId))
  } catch {
    return undefined
  }
}

function versionsOf(value: Record<string, unknown>): Version[] {
  if (!Array.isArray(value.versions)) return []
  return value.versions.map(version).filter((item): item is Version => item !== undefined)
}

function ownChoice(
  asset: Record<string, unknown>,
  projectId: string,
  name: string,
  versions: Version[],
): EditOriginalChoice | undefined {
  const current = version(asset.currentVersion)
  if (
    asset.projectId !== projectId ||
    !current ||
    !versions.some((item) => item.versionId === current.versionId)
  ) {
    return undefined
  }
  return {
    id: String(asset.id) + ':' + current.versionId,
    assetId: String(asset.id),
    ...current,
    name,
    origin: '本项目',
  }
}

function referenceChoice(
  asset: Record<string, unknown>,
  projectId: string,
  name: string,
  versions: Version[],
): EditOriginalChoice | undefined {
  const reference = asset.reference
  if (!isRecord(reference) || reference.state !== 'active' || typeof reference.versionId !== 'string')
    return undefined
  const fixed = versions.find((item) => item.versionId === reference.versionId)
  if (!fixed) return undefined
  const current = version(asset.currentVersion)
  if (asset.projectId === projectId && fixed.versionId === current?.versionId) return undefined
  return {
    id: String(asset.id) + ':' + fixed.versionId,
    assetId: String(asset.id),
    ...fixed,
    name,
    origin: '项目引用',
  }
}

function choicesOf(
  row: Record<string, unknown>,
  detail: Record<string, unknown>,
  projectId: string,
): EditOriginalChoice[] {
  if (!isRecord(detail.asset)) return []
  const asset = detail.asset
  const name = typeof asset.name === 'string' ? asset.name : String(row.id)
  const versions = versionsOf(asset)
  return [
    ownChoice(asset, projectId, name, versions),
    referenceChoice(asset, projectId, name, versions),
  ].filter((item): item is EditOriginalChoice => item !== undefined)
}

/** 列表中跨项目素材只代表当前版本；导入引用必须读取其固定版本。 */
export async function fetchEditApprovalOriginals(
  base: string,
  projectId: string,
): Promise<EditOriginalChoice[]> {
  const assetsBase = base.replace(/\/edits$/u, '/assets')
  const payload = await json(assetsBase)
  if (!isRecord(payload) || !Array.isArray(payload.assets)) throw new Error('原片列表响应异常')
  const result: EditOriginalChoice[] = []
  for (const row of payload.assets) {
    if (!isRecord(row) || typeof row.id !== 'string' || row.category !== 'video') continue
    const detail = await fetchDetail(assetsBase, row.id)
    if (isRecord(detail) && isRecord(detail.asset)) result.push(...choicesOf(row, detail, projectId))
  }
  return result
}

export async function fetchProposalReferenceAsset(
  workspaceId: string,
  projectId: string,
  proposalId: string,
): Promise<string | null> {
  if (!proposalId) return null
  const overview = await fetchReferenceOverview(referenceBasePath(workspaceId, projectId))
  const proposal = overview.proposals.find((item) => item.proposalId === proposalId)
  return proposal?.source.kind === 'reference' ? proposal.source.source.assetId : null
}

export async function fetchEditApprovalOriginalPreview(
  base: string,
  choice: EditOriginalChoice,
): Promise<{ url: string; expiresAt: string }> {
  const path =
    base.replace(/\/edits$/u, '/assets') +
    '/' +
    encodeURIComponent(choice.assetId) +
    '/versions/' +
    encodeURIComponent(choice.versionId) +
    '/read-grants'
  const payload = await json(path, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ purpose: 'preview' }),
  })
  if (
    !isRecord(payload) ||
    !isRecord(payload.grant) ||
    typeof payload.grant.url !== 'string' ||
    typeof payload.grant.expiresAt !== 'string'
  ) {
    throw new Error('原片预览授权不可用，请重试')
  }
  const expiresAt = Date.parse(payload.grant.expiresAt)
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) throw new Error('原片预览授权已过期，请重试')
  return { url: payload.grant.url, expiresAt: payload.grant.expiresAt }
}

function validEndpoints(range: EditReferenceInterval, duration: number): boolean {
  return range.startSeconds >= 0 && range.endSeconds <= duration && range.endSeconds > range.startSeconds
}

function validLength(range: EditReferenceInterval): boolean {
  const length = range.endSeconds - range.startSeconds
  return length >= 8 && length <= 12
}

export function originalRangeError(duration: number, range: EditReferenceInterval | null): string | null {
  if (!Number.isFinite(duration) || duration <= 0) return '请等待原片时长读取完成。'
  if (duration < 12) return range === null ? null : '不足 12 秒的原片使用整片，不提交区间。'
  if (!range) return '满 12 秒的原片必须选择 8～12 秒代表段。'
  if (!Number.isInteger(range.startSeconds) || !Number.isInteger(range.endSeconds))
    return '起讫点请使用整秒。'
  if (!validEndpoints(range, duration)) return '代表段不能超过原片起止边界。'
  return validLength(range) ? null : '代表段须为 8～12 秒。'
}
