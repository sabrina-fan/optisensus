import { deflateSync } from 'node:zlib'
import { RENDER_RECIPE_FORMAT, type RenderRecipe } from '../render/recipe.js'
import { sha256Hex } from './canonical.ts'
import type { ScriptRatio } from './types.ts'

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const COLOR = { r: 30, g: 58, b: 95 }

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) === 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const checksum = Buffer.alloc(4)
  checksum.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, checksum])
}

function scriptRenderPng(width = 16, height = 16): Buffer {
  const row = Buffer.alloc(1 + width * 3)
  for (let x = 0; x < width; x += 1) {
    row[1 + x * 3] = COLOR.r
    row[2 + x * 3] = COLOR.g
    row[3 + x * 3] = COLOR.b
  }
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 2
  header[10] = 0
  header[11] = 0
  header[12] = 0
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function scriptRenderDimensions(ratio: ScriptRatio): { width: number; height: number } {
  return ratio === '16:9' ? { width: 160, height: 90 } : { width: 90, height: 160 }
}

function scriptRenderFrames(seconds: number): number {
  const bounded = Math.min(10, Math.max(4, Number.isFinite(seconds) ? seconds : 4))
  return Math.min(20, Math.max(4, Math.round(bounded * 2)))
}

export function buildScriptRenderRecipe(input: { title: string; ratio: ScriptRatio; seconds: number }): {
  recipe: RenderRecipe
  png: Buffer
} {
  const png = scriptRenderPng()
  const size = scriptRenderDimensions(input.ratio)
  const recipe: RenderRecipe = {
    format: RENDER_RECIPE_FORMAT,
    version: 1,
    engine: 'chromium-static',
    template: { id: 'card', version: 1 },
    input: {
      path: 'source.png',
      sha256: sha256Hex(png),
      bytes: png.length,
      kind: 'image',
    },
    output: {
      width: size.width,
      height: size.height,
      fps: 2,
      frames: scriptRenderFrames(input.seconds),
    },
    audio: { mode: 'silent' },
    timeoutMs: 45_000,
    font: { family: 'Noto Sans CJK SC' },
    title: input.title,
  }
  return { recipe, png }
}
