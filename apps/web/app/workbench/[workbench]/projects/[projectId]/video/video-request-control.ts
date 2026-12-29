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

function closeCreatedDialog(before: ReadonlySet<Element>): void {
  const dialog = Array.from(
    document.querySelectorAll<HTMLDialogElement>('dialog[data-testid="video-cost-confirm"]'),
  ).find((entry) => !before.has(entry))
  if (!dialog) return
  if (dialog.open) dialog.close()
  else dialog.remove()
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
  const before = new Set(document.querySelectorAll('dialog[data-testid="video-cost-confirm"]'))
  const confirmation = confirmVideo(quote, body.profileKey, body.resolution)
  const closeDialog = () => closeCreatedDialog(before)
  signal.addEventListener('abort', closeDialog, { once: true })
  try {
    return await awaitWithSignal(confirmation, signal)
  } finally {
    signal.removeEventListener('abort', closeDialog)
    if (signal.aborted) closeDialog()
  }
}
