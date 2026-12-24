import { createHash } from 'node:crypto'
import { lstat, readFile, realpath, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { renderFail } from './errors.ts'
import { assertRecipeRelativePath, RENDER_LIMITS, type RenderInputSpec } from './recipe.ts'

export type FileSnapshot = {
  sha256: string
  bytes: number
  size: number
  mtimeMs: number
}

export type VerifiedInput = {
  absolutePath: string
  relativePath: string
  kind: RenderInputSpec['kind']
  sha256: string
  bytes: number
  mime: string
  snapshot: FileSnapshot
  bytesData: Buffer
}

function sha256Bytes(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

function startsWithBytes(data: Buffer, signature: readonly number[]): boolean {
  if (data.length < signature.length) return false
  return signature.every((value, index) => data[index] === value)
}

function sniffMediaKind(data: Buffer): { kind: RenderInputSpec['kind']; mime: string } | undefined {
  const png = startsWithBytes(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  if (png) return { kind: 'image', mime: 'image/png' }
  if (startsWithBytes(data, [0xff, 0xd8, 0xff])) return { kind: 'image', mime: 'image/jpeg' }
  const ftyp = data.length >= 12 && data.subarray(4, 8).toString('ascii') === 'ftyp'
  if (ftyp) return { kind: 'video', mime: 'video/mp4' }
  return undefined
}

function isInside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate)
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

async function resolveExistingInput(
  inputsRoot: string,
  relativePath: string,
): Promise<{
  rootReal: string
  candidate: string
  stat: Awaited<ReturnType<typeof lstat>>
}> {
  const safePath = assertRecipeRelativePath(relativePath)
  let rootReal: string
  try {
    rootReal = await realpath(resolve(inputsRoot))
  } catch {
    return renderFail('RENDER_PATH_FORBIDDEN', '输入根目录不可用', 'PATH:inputs-root')
  }
  const candidate = resolve(rootReal, safePath)
  if (!isInside(rootReal, candidate)) {
    renderFail('RENDER_PATH_FORBIDDEN', '输入路径越界', `PATH:${safePath}`)
  }
  const link = await lstat(candidate).catch(() => undefined)
  if (link === undefined) {
    renderFail('RENDER_INPUT_MISMATCH', '输入文件不存在', `MISSING:${safePath}`)
  }
  if (link.isSymbolicLink()) {
    renderFail('RENDER_PATH_FORBIDDEN', '输入文件不得为符号链接', `PATH:${safePath}.symlink`)
  }
  const real = await realpath(candidate).catch(() => undefined)
  if (real === undefined || !isInside(rootReal, real)) {
    renderFail('RENDER_PATH_FORBIDDEN', '输入路径越界或不可读', `PATH:${safePath}.escape`)
  }
  if (!link.isFile()) {
    renderFail('RENDER_PATH_FORBIDDEN', '输入必须为普通文件', `PATH:${safePath}.type`)
  }
  return { rootReal, candidate: real, stat: link }
}

export async function verifyRecipeInput(inputsRoot: string, spec: RenderInputSpec): Promise<VerifiedInput> {
  const resolved = await resolveExistingInput(inputsRoot, spec.path)
  const maxBytes = spec.kind === 'image' ? RENDER_LIMITS.maxImageBytes : RENDER_LIMITS.maxVideoBytes
  if (resolved.stat.size > maxBytes) {
    renderFail('RENDER_INPUT_TOO_LARGE', '输入文件超过大小上限', `MAX_BYTES:${maxBytes}`)
  }
  let data: Buffer
  try {
    data = await readFile(resolved.candidate)
  } catch {
    return renderFail('RENDER_PATH_FORBIDDEN', '输入文件不可读', `PATH:${spec.path}.read`)
  }
  if (data.length !== spec.bytes || data.length !== Number(resolved.stat.size)) {
    renderFail('RENDER_INPUT_MISMATCH', '输入文件大小与固定配方不一致', 'INPUT:bytes')
  }
  const digest = sha256Bytes(data)
  if (digest !== spec.sha256) {
    renderFail('RENDER_INPUT_MISMATCH', '输入文件摘要与固定配方不一致', 'INPUT:sha256')
  }
  const sniffed = sniffMediaKind(data)
  if (sniffed === undefined || sniffed.kind !== spec.kind) {
    renderFail('RENDER_INPUT_MISMATCH', '输入文件类型与固定配方不一致', 'INPUT:magic')
  }
  return {
    absolutePath: resolved.candidate,
    relativePath: spec.path,
    kind: spec.kind,
    sha256: digest,
    bytes: data.length,
    mime: sniffed.mime,
    snapshot: {
      sha256: digest,
      bytes: data.length,
      size: Number(resolved.stat.size),
      mtimeMs: Number(resolved.stat.mtimeMs),
    },
    bytesData: data,
  }
}

function extensionFor(verified: VerifiedInput): string {
  if (verified.mime === 'image/png') return '.png'
  if (verified.mime === 'image/jpeg') return '.jpg'
  return '.mp4'
}

export async function materializeInput(
  verified: VerifiedInput,
  inputDir: string,
): Promise<{
  path: string
  dataUrl: string
}> {
  const path = join(inputDir, `source${extensionFor(verified)}`)
  await writeFile(path, verified.bytesData, { mode: 0o444 })
  const dataUrl = `data:${verified.mime};base64,${verified.bytesData.toString('base64')}`
  return { path, dataUrl }
}

export async function materializeFragment(
  source: string,
  inputDir: string,
): Promise<{
  sha256: string
  path: string
}> {
  const path = join(inputDir, 'fragment.tsx')
  await writeFile(path, source, { encoding: 'utf8', mode: 0o444 })
  return { sha256: sha256Bytes(Buffer.from(source, 'utf8')), path }
}

export async function assertInputUnchanged(
  inputsRoot: string,
  spec: RenderInputSpec,
  before: FileSnapshot,
): Promise<void> {
  let after: VerifiedInput
  try {
    after = await verifyRecipeInput(inputsRoot, spec)
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'unknown'
    return renderFail('RENDER_INPUT_CHANGED', '原片在渲染期间不可读或发生变化', reason)
  }
  if (
    after.snapshot.sha256 !== before.sha256 ||
    after.snapshot.bytes !== before.bytes ||
    after.snapshot.size !== before.size ||
    after.snapshot.mtimeMs !== before.mtimeMs
  ) {
    renderFail('RENDER_INPUT_CHANGED', '原片在渲染期间发生变化', 'INPUT:mutated')
  }
}
