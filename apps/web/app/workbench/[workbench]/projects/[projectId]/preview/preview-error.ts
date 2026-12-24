import { PreviewClientError } from '../../../../../../lib/preview-client.ts'
import { mapErrorText } from '../../../../../../lib/preview-model.ts'

export type MapFailure = { code: string; text: string }

export function previewErrorText(error: unknown, fallback: string): string {
  if (error instanceof PreviewClientError) {
    return error.gap === undefined
      ? `${error.code}：${error.prompt}`
      : mapErrorText({
          code: error.code,
          message: error.message,
          prompt: error.prompt,
          gap: error.gap,
        })
  }
  return error instanceof Error ? error.message : fallback
}

export function mapFailureOf(cause: unknown): MapFailure {
  if (!(cause instanceof PreviewClientError)) {
    return { code: 'PREVIEW_REQUEST_FAILED', text: previewErrorText(cause, '预览时间映射失败') }
  }
  return { code: cause.code, text: previewErrorText(cause, '预览时间映射失败') }
}
