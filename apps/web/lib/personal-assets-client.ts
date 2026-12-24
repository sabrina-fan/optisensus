import type {
  PersonalAssetExportPackage,
  PersonalAssetListResult,
  PersonalAssetMutationResult,
  PersonalAssetReadGrant,
  PersonalAssetReceiptView,
  PersonalAssetReferenceView,
} from './personal-assets-model.ts'
import {
  parseExportResult,
  parseGrantResult,
  parseListResult,
  parseMutationResult,
  parseReferenceResult,
} from './personal-assets-parsers.ts'

export type PersonalAssetsResult<T> = { ok: true; data: T } | { ok: false; message: string; code?: string }

type RequestInput = { method?: 'GET' | 'POST'; body?: unknown }

async function requestRaw(path: string, input: RequestInput): Promise<PersonalAssetsResult<unknown>> {
  const hasBody = input.body !== undefined
  try {
    const response = await fetch(path, {
      method: input.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(hasBody ? { body: JSON.stringify(input.body) } : {}),
      cache: 'no-store',
      credentials: 'same-origin',
    })
    const payload: unknown = await response.json().catch(() => undefined)
    if (response.status === 401) {
      window.location.assign('/login')
      return { ok: false, message: '会话已失效' }
    }
    if (!response.ok) return failureOf(payload, '个人素材请求失败')
    return { ok: true, data: payload }
  } catch {
    return { ok: false, message: '业务服务暂不可用，请稍后重试' }
  }
}

function failureOf(payload: unknown, fallback: string): PersonalAssetsResult<never> {
  const body =
    typeof payload === 'object' && payload !== null ? (payload as Record<string, unknown>) : undefined
  const code = typeof body?.code === 'string' ? body.code : undefined
  const rawMessage = body?.message
  const message =
    typeof rawMessage === 'string' && rawMessage.trim().length > 0 && rawMessage.length <= 200
      ? rawMessage
      : fallback
  return { ok: false, message, ...(code === undefined ? {} : { code }) }
}

async function readParsed<T>(
  path: string,
  input: RequestInput,
  parse: (payload: unknown) => T | undefined,
  invalidMessage: string,
): Promise<PersonalAssetsResult<T>> {
  const raw = await requestRaw(path, input)
  if (!raw.ok) return raw
  const parsed = parse(raw.data)
  return parsed === undefined ? { ok: false, message: invalidMessage } : { ok: true, data: parsed }
}

function entryPath(base: string, entryId: string, suffix: string): string {
  return `${base}/entries/${encodeURIComponent(entryId)}${suffix}`
}

export function listPersonalAssets(base: string): Promise<PersonalAssetsResult<PersonalAssetListResult>> {
  return readParsed(base, {}, parseListResult, '个人素材列表响应异常')
}

export function importPersonalAssets(
  base: string,
  input: { fileName: string; contentBase64: string },
): Promise<PersonalAssetsResult<PersonalAssetMutationResult>> {
  return readParsed(
    `${base}/import`,
    { method: 'POST', body: input },
    parseMutationResult,
    '导入素材响应异常',
  )
}

export function createPersonalText(
  base: string,
  input: { title: string; content: string; tags: string[]; category: string | null },
): Promise<PersonalAssetsResult<PersonalAssetMutationResult>> {
  return readParsed(
    `${base}/entries`,
    { method: 'POST', body: { kind: 'text', ...input } },
    parseMutationResult,
    '创建素材响应异常',
  )
}

export function updatePersonalEntry(
  base: string,
  entryId: string,
  input: { title?: string; content?: string; tags?: string[]; category?: string | null },
): Promise<PersonalAssetsResult<PersonalAssetMutationResult>> {
  return readParsed(
    entryPath(base, entryId, '/update'),
    { method: 'POST', body: input },
    parseMutationResult,
    '更新素材响应异常',
  )
}

export function deletePersonalEntry(
  base: string,
  entryId: string,
): Promise<PersonalAssetsResult<PersonalAssetMutationResult>> {
  return readParsed(
    entryPath(base, entryId, '/delete'),
    { method: 'POST', body: {} },
    parseMutationResult,
    '删除素材响应异常',
  )
}

export function syncPersonalEntries(
  base: string,
  input: {
    edits: Record<string, { title?: string; tags?: string[]; category?: string | null }>
    removed: string[]
    reportMissing: boolean
  },
): Promise<PersonalAssetsResult<PersonalAssetMutationResult>> {
  return readParsed(`${base}/sync`, { method: 'POST', body: input }, parseMutationResult, '同步素材响应异常')
}

export function reconcilePersonalAssets(
  base: string,
): Promise<PersonalAssetsResult<{ outbox: { drained: number; pending: number } }>> {
  return readParsed(
    `${base}/reconcile`,
    { method: 'POST', body: {} },
    (payload) => {
      const raw = payload as { status?: string; outbox?: { drained?: number; pending?: number } } | undefined
      if (
        raw?.status !== 'ok' ||
        typeof raw.outbox?.drained !== 'number' ||
        typeof raw.outbox.pending !== 'number'
      ) {
        return undefined
      }
      return { outbox: { drained: raw.outbox.drained, pending: raw.outbox.pending } }
    },
    '核对持有关系响应异常',
  )
}

export function addPersonalReference(
  base: string,
  entryId: string,
  target: string,
): Promise<
  PersonalAssetsResult<{ reference: PersonalAssetReferenceView; receipt: PersonalAssetReceiptView }>
> {
  return readParsed(
    entryPath(base, entryId, '/references'),
    { method: 'POST', body: { target } },
    parseReferenceResult,
    '添加引用响应异常',
  )
}

export function deletePersonalReference(
  base: string,
  entryId: string,
  referenceId: string,
): Promise<
  PersonalAssetsResult<{ reference: PersonalAssetReferenceView; receipt: PersonalAssetReceiptView }>
> {
  return readParsed(
    entryPath(base, entryId, `/references/${encodeURIComponent(referenceId)}/delete`),
    { method: 'POST', body: {} },
    parseReferenceResult,
    '移除引用响应异常',
  )
}

export function readPersonalGrant(
  base: string,
  entryId: string,
  purpose: 'preview' | 'transfer' = 'preview',
): Promise<PersonalAssetsResult<PersonalAssetReadGrant>> {
  return readParsed(
    entryPath(base, entryId, '/read-grants'),
    { method: 'POST', body: { purpose } },
    parseGrantResult,
    '读取授权响应异常',
  )
}

export function exportPersonalAssets(
  base: string,
  entryIds?: string[],
): Promise<PersonalAssetsResult<{ package: PersonalAssetExportPackage; receipt: PersonalAssetReceiptView }>> {
  const body = entryIds && entryIds.length > 0 ? { entryIds } : {}
  return readParsed(`${base}/export`, { method: 'POST', body }, parseExportResult, '导出素材响应异常')
}
