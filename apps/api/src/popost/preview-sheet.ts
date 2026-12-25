import { createCanvas, loadImage } from '@napi-rs/canvas'
import { PopostError } from './errors.ts'
import type { PopostSpec } from './types.ts'
import type { EncodedPage } from './video-encode.ts'
import type { VoicePlan } from './voice-plan.ts'

export type PreviewSheetInput = {
  name: string
  spec: PopostSpec
  voices: readonly VoicePlan[]
  pages: readonly EncodedPage[]
}

const TILE_WIDTH = 240
const GAP = 16
const PADDING = 24
const HEADER = 56
const CAPTION = 44
const MAX_COLUMNS = 3

function tileHeightOf(spec: PopostSpec): number {
  const raw = Math.round((TILE_WIDTH * spec.height) / spec.width)
  return Math.min(420, Math.max(180, raw))
}

function drawTile(
  ctx: ReturnType<ReturnType<typeof createCanvas>['getContext']>,
  input: {
    image: Awaited<ReturnType<typeof loadImage>>
    x: number
    y: number
    tileHeight: number
    heading: string
    caption: string
  },
): void {
  ctx.fillStyle = '#1e293b'
  ctx.fillRect(input.x, input.y, TILE_WIDTH, input.tileHeight)
  const scale = Math.min(TILE_WIDTH / input.image.width, input.tileHeight / input.image.height)
  const width = Math.round(input.image.width * scale)
  const height = Math.round(input.image.height * scale)
  const dx = input.x + Math.round((TILE_WIDTH - width) / 2)
  const dy = input.y + Math.round((input.tileHeight - height) / 2)
  ctx.drawImage(input.image, dx, dy, width, height)
  ctx.fillStyle = '#f8fafc'
  ctx.font = '600 16px "Noto Sans CJK SC", sans-serif'
  ctx.fillText(input.heading.slice(0, 14), input.x, input.y + input.tileHeight + 20)
  ctx.fillStyle = '#94a3b8'
  ctx.font = '13px "Noto Sans CJK SC", sans-serif'
  ctx.fillText(input.caption, input.x, input.y + input.tileHeight + 38)
}

function captionOf(spec: PopostSpec, voice: VoicePlan | undefined): string {
  if (spec.format !== 'video' || voice === undefined) return '图文页面'
  return `${voice.frames} 帧 · ${voice.seconds.toFixed(2)} 秒 · ${voice.voiceSource === 'none' ? '无旁白' : voice.voiceSource === 'uploaded' ? '上传配音' : '自动旁白'}`
}

export async function buildPreviewSheet(input: PreviewSheetInput): Promise<Buffer> {
  if (input.pages.length === 0) throw new PopostError('POPOST_RENDER_FAILED', '预览缺少场景页面')
  const tileHeight = tileHeightOf(input.spec)
  const columns = Math.min(input.pages.length, MAX_COLUMNS)
  const rows = Math.ceil(input.pages.length / columns)
  const width = PADDING * 2 + columns * TILE_WIDTH + (columns - 1) * GAP
  const height = PADDING * 2 + HEADER + rows * (tileHeight + CAPTION) + (rows - 1) * GAP
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#0f172a'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = '#e2e8f0'
  ctx.font = '700 24px "Noto Sans CJK SC", sans-serif'
  ctx.fillText(`${input.name} · 场景预览`, PADDING, PADDING + 24)
  for (let index = 0; index < input.pages.length; index += 1) {
    const page = input.pages[index]!
    const scene = input.spec.scenes[index]
    let image: Awaited<ReturnType<typeof loadImage>>
    try {
      image = await loadImage(page.bytes)
    } catch {
      throw new PopostError('POPOST_RENDER_FAILED', '预览页面无法读取')
    }
    const column = index % columns
    const row = Math.floor(index / columns)
    const x = PADDING + column * (TILE_WIDTH + GAP)
    const y = PADDING + HEADER + row * (tileHeight + CAPTION + GAP)
    drawTile(ctx, {
      image,
      x,
      y,
      tileHeight,
      heading: scene?.heading ?? page.id,
      caption: captionOf(input.spec, input.voices[index]),
    })
  }
  return canvas.toBuffer('image/jpeg', 90)
}
