import { PopostError } from './errors.ts'
import type { PopostRenderRecord } from './types.ts'

type Order = { idempotencyKey: string; requestHash: string; synthesisId?: string }

export type SpeechOrders = {
  find(index: number): Order | undefined
  save(index: number, order: Order | null): Promise<void>
}

// 渲染失败后仍需按镜头恢复，内部查单信息不能进入预览响应和导出包。
export function publicManifest(manifest: Record<string, unknown>) {
  const { speechOrders: _orders, ...visible } = manifest
  return visible
}

export function renderSpeechOrders(
  record: PopostRenderRecord,
  persist: (manifest: Record<string, unknown>) => Promise<void>,
) {
  const orders = readOrders(record.manifest.speechOrders)
  const manifest = (visible: Record<string, unknown>) => ({
    ...visible,
    speechOrders: Array.from(orders, ([index, order]) => ({ ...order, index })),
  })
  return {
    manifest,
    find: (index: number) => orders.get(index),
    async save(index: number, order: Order | null) {
      if (order) orders.set(index, order)
      else orders.delete(index)
      await persist(manifest(record.manifest))
    },
  }
}

function invalidOrder() {
  return new PopostError('POPOST_SPEECH_FAILED', '原语音任务记录异常，请核对')
}

function readOrders(saved: unknown) {
  const orders = new Map<number, Order>()
  if (saved !== undefined) {
    if (!Array.isArray(saved)) throw invalidOrder()
    for (const raw of saved as unknown[]) {
      if (!raw || typeof raw !== 'object') throw invalidOrder()
      const item = raw as Record<string, unknown>
      const order = parseOrder(item)
      orders.set(order.index, order)
    }
  }
  return orders
}

function parseOrder(item: Record<string, unknown>) {
  if (
    typeof item.index !== 'number' ||
    !Number.isInteger(item.index) ||
    typeof item.idempotencyKey !== 'string' ||
    typeof item.requestHash !== 'string' ||
    (item.synthesisId !== undefined && typeof item.synthesisId !== 'string')
  )
    throw invalidOrder()
  return {
    index: item.index,
    requestHash: item.requestHash,
    idempotencyKey: item.idempotencyKey,
    ...(item.synthesisId === undefined ? {} : { synthesisId: item.synthesisId }),
  }
}
