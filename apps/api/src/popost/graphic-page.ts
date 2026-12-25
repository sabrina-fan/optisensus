import { isRenderError } from '../render/errors.ts'
import { PopostError } from './errors.ts'
import { ffmpegRun, isTimeoutError, type MediaContext } from './media-run.ts'
import type { PopostSpec } from './types.ts'
import type { VisualPlan } from './visual-plan.ts'

export type GraphicPageInput = {
  spec: PopostSpec
  visual: VisualPlan
  overlayPng: string
  outputPng: string
  ctx: MediaContext
}

export async function composeGraphicPage(input: GraphicPageInput): Promise<void> {
  const { width, height } = input.spec
  const scale = `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1`
  const base =
    input.visual.kind === 'video' ? `[0:v]${scale},fps=30,format=rgba[bg]` : `[0:v]${scale},format=rgba[bg]`
  const filter = `${base};[1:v]format=rgba[ov];[bg][ov]overlay=0:0:shortest=1,format=rgb24[v]`
  try {
    await ffmpegRun(
      input.ctx,
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        ...(input.visual.kind === 'video' ? [] : ['-loop', '1']),
        '-i',
        input.visual.assetPath,
        '-i',
        input.overlayPng,
        '-filter_complex',
        filter,
        '-map',
        '[v]',
        '-frames:v',
        '1',
        input.outputPng,
      ],
      '图文页面合成',
    )
  } catch (error) {
    if (isTimeoutError(error)) throw error
    if (isRenderError(error)) {
      throw new PopostError('POPOST_RENDER_FAILED', error.message)
    }
    throw new PopostError('POPOST_RENDER_FAILED', '图文页面合成失败')
  }
}
