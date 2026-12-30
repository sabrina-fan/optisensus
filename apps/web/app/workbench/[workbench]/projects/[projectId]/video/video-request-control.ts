import { triggerBrowserDownload } from '../../../../../../lib/delivery-download.ts'
import { send } from '../../../../../../lib/video-generation-http.ts'
import { confirmVideo, parseVideoQuote } from '../../../../../../lib/video-price.ts'
import type {
  VideoGenerationRequestBody,
  VideoPreflightPlan,
} from '../../../../../../lib/video-generation-types.ts'

export function awaitWithSignal<Value>(pending: Promise<Value>, signal: AbortSignal): Promise<Value> {
  if (signal.aborted) {
    void pending.catch(() => undefined)
    return Promise.reject(signal.reason ?? new Error('请求已取消'))
  }
  return new Promise<Value>((resolve, reject) => {
    const abort = () => reject(signal.reason ?? new Error('请求已取消'))
    signal.addEventListener('abort', abort, { once: true })
    pending.then(
      (value) => {
        signal.removeEventListener('abort', abort)
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', abort)
        reject(error)
      },
    )
  })
}

export function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw signal.reason ?? new Error('请求已取消')
}

export function assertPreflightMatches(
  plan: VideoPreflightPlan,
  body: VideoGenerationRequestBody,
  configVersion: number,
): void {
  if (
    plan.profileKey !== body.profileKey ||
    plan.configVersion !== configVersion ||
    plan.parameters.prompt !== body.parameters.prompt
  )
    throw new Error('预检模型版本或提示词不匹配，请刷新')
}

export async function quoteAndConfirmVideo(
  path: string,
  body: VideoGenerationRequestBody,
  signal: AbortSignal,
): Promise<string> {
  throwIfAborted(signal)
  const quoteRequest = send(path + '/video/quote', 'POST', body, '视频核价失败')
  const { payload } = await awaitWithSignal(quoteRequest, signal)
  throwIfAborted(signal)

  const quote = parseVideoQuote(payload.quote)
  return confirmVideo(quote, body.profileKey, body.resolution, signal)
}

export async function downloadFromGrant(url: string, fileName: string, signal: AbortSignal): Promise<void> {
  const combined = AbortSignal.any([signal, AbortSignal.timeout(60_000)])
  let response: Response
  try {
    response = await fetch(url, { cache: 'no-store', signal: combined })
  } catch (caught) {
    if (signal.aborted) throw caught
    throw new Error('视频文件下载失败，请稍后重试')
  }
  throwIfAborted(signal)
  if (!response.ok) throw new Error(`视频文件下载失败（${response.status}）`)
  const blob = await awaitWithSignal(response.blob(), signal)
  throwIfAborted(signal)
  const blobUrl = URL.createObjectURL(blob)
  triggerBrowserDownload(blobUrl, fileName)
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
}
