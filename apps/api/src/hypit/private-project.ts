import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseImageInfo } from '../frame-image-info.ts'
import { renderScratchBase } from '../render/scratch.ts'
import { assertUniqueTrackSlots, scopeOf, type BuildProject } from './build.ts'
import { digest, programDigest } from './build-files.ts'
import { fail } from './errors.ts'
import { loadSvmlFile } from './svml.ts'
import { loadSvrun } from './svrun.ts'

export type PrivateInput = {
  project: BuildProject
  entryFile: string
  files: Record<string, string>
  images: Record<string, Buffer>
}

export type PrivatePlan = {
  target: string
  width: number
  height: number
  frameRate: number
  frameCount: number
  durationSeconds: number
  projectSha256: string
  programSha256: string
}

const VERSION = 'ic-013-private@1'
const DERIVED = '__hypit_author.svrun'

function invalid(): never {
  fail('SVML_INVALID', '工程必须只包含已授权的平铺源码和图片')
}

function fields(value: unknown, keys?: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  const prototype: unknown = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) return invalid()
  const names = Object.keys(value)
  if (keys && (names.length !== keys.length || names.some((name) => !keys.includes(name)))) return invalid()
}

function imageBytes(name: string, bytes: Buffer) {
  if (!/^[\w-]+\.(png|jpe?g)$/u.test(name) || !Buffer.isBuffer(bytes) || bytes.length > 16 * 1024 * 1024)
    return invalid()
  const copy = Buffer.from(bytes)
  const parsed = parseImageInfo(copy)
  if (!parsed.ok || parsed.info.format !== (name.endsWith('.png') ? 'png' : 'jpeg'))
    fail('MEDIA_INVALID', '图片格式或尺寸不合法')
  return copy
}

function textFiles(files: PrivateInput['files']) {
  const entries = new Map<string, Buffer>()
  for (const [name, text] of Object.entries(files)) {
    if (!/^[\w-]+\.(svml|svs|svrun)$/u.test(name) || name === DERIVED) return invalid()
    if (
      typeof text !== 'string' ||
      text.length > 32000 ||
      /\.\.|\\|:\/\/|<script|file:|=\s*["']\//iu.test(text)
    )
      return invalid()
    const bytes = Buffer.from(text)
    if (bytes.toString('utf8') !== text) return invalid()
    entries.set(name, bytes)
  }
  return entries
}

function sources(input: PrivateInput) {
  fields(input, ['project', 'entryFile', 'files', 'images'])
  fields(input.project, ['projectId', 'workspaceId', 'ownerNamespace', 'projectVersion'])
  fields(input.files)
  fields(input.images)
  const { entryFile, files, images } = input
  if (
    typeof entryFile !== 'string' ||
    !Object.hasOwn(files, entryFile) ||
    !/\.(svml|svrun)$/u.test(entryFile)
  )
    return invalid()
  if (Object.keys(files).length > 12 || Object.keys(images).length > 8) return invalid()
  const entries = textFiles(files)
  let remaining = 64 * 1024 * 1024
  for (const [name, bytes] of Object.entries(images)) {
    const data = imageBytes(name, bytes)
    remaining -= data.length
    if (remaining < 0) fail('SOURCE_TOO_LARGE', '工程图片超过上限')
    entries.set(name, data)
  }
  return entries
}

function writeInput(dir: string, name: string, data: Buffer) {
  writeFileSync(join(dir, name), data, { flag: 'wx', mode: 0o400 })
}

function runForAuthor(dir: string, entry: string, files: Map<string, Buffer>) {
  const author = loadSvmlFile(join(dir, entry), { projectDir: dir })
  const id = author.video.id
  if (!/^[\w-]+$/u.test(id)) return invalid()
  const source = [
    '<?svml using="@hypit/markup/run@1"?>',
    '<svrun version="1">',
    '  <author source="./' + entry + '"/>',
    '  <target output="' + id + '.video"/>',
    '</svrun>',
    '',
  ].join('\n')
  const bytes = Buffer.from(source)
  files.set(DERIVED, bytes)
  writeInput(dir, DERIVED, bytes)
  return DERIVED
}

function compile(dir: string, input: PrivateInput) {
  const files = sources(input)
  const scope = scopeOf(input.project)
  const { entryFile } = input
  for (const [name, bytes] of files) writeInput(dir, name, bytes)
  const run = entryFile.endsWith('.svml') ? runForAuthor(dir, entryFile, files) : entryFile
  const info = loadSvrun(join(dir, run), { projectDir: dir })
  assertUniqueTrackSlots(info.program)
  const { program, targets } = info
  const target = targets[0]
  if (targets.length !== 1 || !target || !/^[\w-]+\.video$/u.test(target)) return invalid()
  const manifest = [...files.keys()].sort().map((name) => [name, digest(files.get(name)!)])
  const projectSha256 = digest(JSON.stringify([VERSION, scope, entryFile, run, manifest]))
  const { width, height } = program.canvas
  const { frameRate } = program.clock
  const { frameCount } = program.timeline
  if (width % 2 || height % 2) fail('SVML_UNSUPPORTED', 'H.264 输出需要偶数宽高')
  const plan: PrivatePlan = {
    target,
    width,
    height,
    frameRate,
    frameCount,
    durationSeconds: frameCount / frameRate,
    projectSha256,
    programSha256: programDigest(program, targets),
  }
  return { plan, info, project: { ...input.project } }
}

export async function withPrivateProject<T>(
  input: PrivateInput,
  action: (compiled: ReturnType<typeof compile>) => Promise<T>,
): Promise<T> {
  const dir = mkdtempSync(join(renderScratchBase(), 'hypit-source-'))
  try {
    return await action(compile(dir, input))
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}
