import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
export const CREATED = '2026-01-01T00:00:00.000Z'
export const UPDATED = '2026-01-02T00:00:00.000Z'
export function syntheticBytes(seed: string, kind: 'png' | 'media' = 'media'): Buffer {
  const bytes = Buffer.alloc(96)
  if (kind === 'png') PNG_HEADER.copy(bytes)
  Buffer.from(`synthetic-${seed}`).copy(bytes, kind === 'png' ? PNG_HEADER.length : 0)
  return bytes
}

export async function writeBytes(root: string, relative: string, bytes: Buffer): Promise<void> {
  const target = join(root, relative)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, bytes, { mode: 0o600 })
}

export async function writeText(root: string, relative: string, value: string): Promise<void> {
  await writeBytes(root, relative, Buffer.from(value, 'utf8'))
}

export async function writeJson(root: string, relative: string, value: unknown): Promise<void> {
  await writeText(root, relative, JSON.stringify(value, null, 2))
}

export function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0')
}
