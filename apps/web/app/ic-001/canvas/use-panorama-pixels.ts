import { useLayoutEffect, useMemo, useState } from 'react'
import type { CanvasMediaSummary, CanvasNode } from '../../../lib/canvas-archive-types.ts'
import { asRecord, sha256Hex } from '../../../lib/canvas-archive-wire.ts'
import { readBoundedStream } from '../../../lib/proxy-body.ts'
import { readSession } from '../../../lib/workspace-client.ts'
import { readJsonRecord } from '../../../lib/identity-client.ts'
import { sessionAccountKey } from '../../../lib/workbench-session-identity.ts'
import { useWorkbenchSession } from '../../workbench/WorkbenchSessionProvider.tsx'
import { useArchiveSource } from './BoardArchiveMedia.tsx'
import { mediaSource } from './BoardMedia.tsx'

type Session = NonNullable<ReturnType<typeof useWorkbenchSession>>

async function stillAuthorized(session: Session, signal: AbortSignal) {
  const response = await readSession(signal)
  const body = response.ok ? await readJsonRecord(response) : undefined
  const user = asRecord(body?.user)
  if (
    body?.status !== 'ok' ||
    typeof user?.id !== 'string' ||
    sessionAccountKey(user.id) !== session.user?.accountKey
  )
    return false
  return (await session.scope.current?.(user, signal)) === 'active'
}

async function archivedImage(url: string, file: CanvasMediaSummary, signal: AbortSignal) {
  const response = await fetch(url, {
    mode: 'same-origin',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal,
  })
  const type = response.headers.get('content-type')
  if (response.status !== 200 || !type?.startsWith('image/') || type !== file.mimeType.toLowerCase()) {
    await response.body?.cancel()
    throw Error('全景图来源已变化')
  }
  // 同源代理转为分块传输时没有长度头，核对实际字节数和归档摘要。
  const result = await readBoundedStream(response.body, file.bytes)
  if (!result.ok || result.bytes.length !== file.bytes || (await sha256Hex(result.bytes)) !== file.sha256)
    throw Error('全景图内容与存档不一致')
  return new Blob([new Uint8Array(result.bytes)], { type })
}

async function sourceImage(
  node: CanvasNode,
  file: CanvasMediaSummary | undefined,
  url: string | undefined,
  signal: AbortSignal,
) {
  // 已归档的节点只信任当前版本的预览，失权时不能降级使用残留的内嵌图。
  if (node.metadata.storageKey !== undefined && node.metadata.storageKey !== '') {
    if (!url || !file?.sha256) throw Error('全景图未归档')
    return archivedImage(url, file, signal)
  }
  const inline = mediaSource(node)
  if (!inline?.startsWith('data:image/')) throw Error('缺少全景图片')
  return (await fetch(inline, { signal })).blob()
}

async function pixels(blob: Blob, signal: AbortSignal) {
  signal.throwIfAborted()
  const bitmap = await createImageBitmap(blob)
  const target = document.createElement('canvas')
  try {
    signal.throwIfAborted()
    const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height))
    target.width = Math.max(1, Math.round(bitmap.width * scale))
    target.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = target.getContext('2d')
    if (!ctx) throw Error('无法创建全景预览')
    ctx.drawImage(bitmap, 0, 0, target.width, target.height)
    return ctx.getImageData(0, 0, target.width, target.height)
  } finally {
    bitmap.close()
    target.width = 0
  }
}

export function usePixels(node: CanvasNode, file: CanvasMediaSummary | undefined) {
  const url = useArchiveSource(node)
  const session = useWorkbenchSession()
  const source = useMemo(() => ({ node, file, url, session }), [node, file, url, session])
  const [result, set] = useState<{ source: typeof source; image?: ImageData }>()
  useLayoutEffect(() => {
    const { session, node, file, url } = source
    if (!session?.user || session.access !== 'active') return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30000)])
    let image: ImageData | undefined
    async function load(current: Session) {
      const blob = await sourceImage(node, file, url, signal)
      image = await pixels(blob, signal)
      if (!(await stillAuthorized(current, signal))) throw Error('全景图权限已变化')
      signal.throwIfAborted()
      set({ source, image })
    }
    void load(session).catch(() => {
      image?.data.fill(0)
      if (!controller.signal.aborted) set({ source })
    })
    return () => {
      controller.abort()
      image?.data.fill(0)
    }
  }, [source])
  return result?.source === source ? result : undefined
}
