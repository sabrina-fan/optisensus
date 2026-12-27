import { randomUUID } from 'node:crypto'
import { parseTemplateSnapshot } from './snapshot.ts'
import type { JsonValue, TemplateVersion } from './types.ts'

// 服务端来源随版本持久化。Symbol 不进入 HTTP、任务快照或用户可提交的 JSON。
export const bundleSource = Symbol('bundleSource')
export type StoredTemplateVersion = TemplateVersion & { [bundleSource]?: string | undefined }

export function versionData(
  createdByUserId: string,
  templateId: string,
  version: number,
  parsed: ReturnType<typeof parseTemplateSnapshot>,
  bundleEntryId?: string,
) {
  const id = `tmv_${randomUUID()}`
  // 绑定写入时生成的行 ID。普通 SH-006 快照即使形状相同，也不能声明来源。
  const data = bundleEntryId
    ? parseTemplateSnapshot({ versionId: id, bundleEntryId, snapshot: parsed.snapshot })
    : parsed
  return { id, templateId, version, ...data, createdByUserId }
}

function isBound(
  value: JsonValue,
  id: unknown,
): value is { versionId: string; bundleEntryId: string; snapshot: JsonValue } {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof id === 'string' &&
    value.versionId === id &&
    typeof value.bundleEntryId === 'string' &&
    Object.hasOwn(value, 'snapshot')
  )
}

export function storedSnapshot(row: Record<string, unknown>) {
  const parsed = parseTemplateSnapshot(row.snapshot)
  if (parsed.snapshotHash !== row.snapshotHash) throw new Error('模板快照摘要不一致')
  if (!isBound(parsed.snapshot, row.id)) return { ...parsed, [bundleSource]: undefined }
  return { ...parseTemplateSnapshot(parsed.snapshot.snapshot), [bundleSource]: parsed.snapshot.bundleEntryId }
}
