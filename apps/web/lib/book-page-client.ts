type ImageLoadResult =
  | { kind: 'aborted' }
  | { kind: 'ready'; blob: Blob }
  | { kind: 'error'; message: string }

function errorCodeAndMessage(payload: unknown): { code: string; message: string } {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { code: '', message: '' }
  const record = payload as Record<string, unknown>
  return {
    code: typeof record.code === 'string' ? record.code.trim() : '',
    message: typeof record.message === 'string' ? record.message.trim() : '',
  }
}

async function imageFailure(response: Response): Promise<string> {
  const fallback = `HTTP ${response.status}`
  const raw = await response.text().catch(() => '')
  if (!raw) return fallback
  try {
    const detail = errorCodeAndMessage(JSON.parse(raw) as unknown)
    if (!detail.code && !detail.message) return fallback
    const label = detail.code ? `${detail.code}（${fallback}）` : fallback
    return detail.message ? `${label}：${detail.message}` : label
  } catch {
    return fallback
  }
}

function responseContentType(response: Response): string {
  const header = response.headers.get('content-type')
  return header?.split(';')[0]?.trim().toLowerCase() ?? ''
}

function networkErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return '请求被中断'
}

export async function loadSourcePageImage(
  base: string,
  bookId: string,
  pageNumber: number,
  signal: AbortSignal,
): Promise<ImageLoadResult> {
  // 同源图片代理只接受无查询参数的规范路径；版本变化通过依赖重建并强制 no-store 读取。
  const imageUrl = `${base}/${encodeURIComponent(bookId)}/pages/${pageNumber}/image`
  try {
    const response = await fetch(imageUrl, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'image/*, application/json' },
      signal,
    })
    if (signal.aborted) return { kind: 'aborted' }
    if (!response.ok) return { kind: 'error', message: await imageFailure(response) }
    const contentType = responseContentType(response)
    if (!contentType.startsWith('image/')) {
      return {
        kind: 'error',
        message: `INVALID_IMAGE_RESPONSE（HTTP 200）：响应类型 ${contentType || '未知'}`,
      }
    }
    const blob = await response.blob()
    if (signal.aborted) return { kind: 'aborted' }
    if (blob.size === 0) return { kind: 'error', message: 'EMPTY_PAGE_IMAGE：原页图片为空' }
    return { kind: 'ready', blob }
  } catch (error) {
    if (signal.aborted) return { kind: 'aborted' }
    return { kind: 'error', message: `PAGE_IMAGE_NETWORK_ERROR：${networkErrorMessage(error)}` }
  }
}
