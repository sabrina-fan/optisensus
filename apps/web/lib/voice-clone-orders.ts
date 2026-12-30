import { asRecord } from './identity-client.ts'
import { sha256HexOf } from './upload-stream.ts'
import type { Selection, Order, Scope, Source } from './voice-clone-client.ts'

type Draft = Omit<Order, 'idempotencyKey'>
function digest(values: unknown[]) {
  return sha256HexOf(new TextEncoder().encode(JSON.stringify(values)))
}
function storageKey({ scope, source }: Selection) {
  return (
    'ic.voice.v1.' +
    digest([
      scope.accountKey,
      scope.workspaceId,
      scope.projectId,
      source.assetId,
      source.versionId,
      source.enrollmentProfileKey,
    ])
  )
}
export function orderOf(selection: Selection, draft: Draft): Order {
  const { text, rate, synthesisProfileKey } = draft
  return { ...draft, idempotencyKey: digest([storageKey(selection), text, rate, synthesisProfileKey]) }
}
export function saveOrder(selection: Selection, order: Order, id?: string) {
  sessionStorage.setItem('ic.voice.receipt.' + order.idempotencyKey, id ?? '')
  sessionStorage.setItem(storageKey(selection), JSON.stringify(order))
}
export function lastOrder(selection: Selection) {
  try {
    const raw = sessionStorage.getItem(storageKey(selection))
    if (raw === null) return null
    const saved = asRecord(JSON.parse(raw))
    if (!saved) return null
    const { text, rate, synthesisProfileKey } = saved
    if (typeof text !== 'string' || typeof rate !== 'number' || typeof synthesisProfileKey !== 'string')
      return null
    const order = orderOf(selection, { text, rate, synthesisProfileKey })
    if (order.idempotencyKey !== saved.idempotencyKey) return null
    return order
  } catch {
    return null
  }
}

// 原文仅保留最后一单。改回更早的参数时，凭原键和已知单号查回。
export function knownReceipt(order: Order) {
  try {
    return sessionStorage.getItem('ic.voice.receipt.' + order.idempotencyKey)
  } catch {
    return null
  }
}

function choiceKey(scope: Scope, canvasId: string) {
  return 'ic.voice.choice.' + digest([scope.accountKey, scope.workspaceId, scope.projectId, canvasId])
}
export function rememberChoice({ scope, source }: Selection, canvasId: string) {
  try {
    sessionStorage.setItem(choiceKey(scope, canvasId), JSON.stringify(source))
  } catch {
    /* 未保存选项时，重开仍从项目授权清单核验。 */
  }
}
export function lastChoice(scope: Scope, canvasId: string): Source | null {
  try {
    const stored = sessionStorage.getItem(choiceKey(scope, canvasId))
    const value = stored && asRecord(JSON.parse(stored))
    if (!value) return null
    const { assetId, versionId, enrollmentProfileKey } = value
    if (
      typeof assetId !== 'string' ||
      typeof versionId !== 'string' ||
      typeof enrollmentProfileKey !== 'string'
    )
      return null
    return { assetId, versionId, enrollmentProfileKey }
  } catch {
    return null
  }
}
