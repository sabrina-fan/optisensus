import { createCanvas } from '@napi-rs/canvas'
import { rm } from 'node:fs/promises'

export async function createMinimalPng(width: number, height: number): Promise<Buffer> {
  const canvas = createCanvas(width, height)
  const context = canvas.getContext('2d')
  context.fillStyle = '#336699'
  context.fillRect(0, 0, width, height)
  return canvas.toBuffer('image/png')
}

export async function createMinimalJpeg(width: number, height: number): Promise<Buffer> {
  const canvas = createCanvas(width, height)
  const context = canvas.getContext('2d')
  context.fillStyle = '#993366'
  context.fillRect(0, 0, width, height)
  return canvas.toBuffer('image/jpeg', 80)
}

export async function createMinimalWebp(width: number, height: number): Promise<Buffer> {
  const canvas = createCanvas(width, height)
  const context = canvas.getContext('2d')
  context.fillStyle = '#339966'
  context.fillRect(0, 0, width, height)
  const buffer = canvas.toBuffer('image/webp')
  return buffer
}

export async function cleanupDir(path: string): Promise<void> {
  await rm(path, { recursive: true, force: true })
}
