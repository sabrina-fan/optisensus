import { createHash } from 'node:crypto'
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { MAX_CANVAS_ARCHIVE_BYTES } from '../canvas-archive-zip.ts'
import { isInsideRoot } from '../render/scratch.ts'
import { fail } from './errors.ts'
import { RUNTIME_MISSING_MESSAGE, runtimePathFor } from './runtime.ts'
import { locateProjectFile, type RenderProgram } from './svml-model.ts'
import { attrRequired, attrText, parseXml } from './xml.ts'

export function digest(data: Buffer | string) {
  return createHash('sha256').update(data).digest('hex')
}

function invalidPath(): never {
  fail('SOURCE_PATH', '构建文件须位于任务目录内，且不能使用链接')
}

function localName(root: string, path: string) {
  const name = relative(root, path)
  if (!name || !isInsideRoot(root, path) || name.includes('\\')) return invalidPath()
  if (lstatSync(root).isSymbolicLink()) return invalidPath()
  let current = root
  for (const part of name.split(sep)) {
    current = resolve(current, part)
    const stat = lstatSync(current, { throwIfNoEntry: false })
    if (stat?.isSymbolicLink()) return invalidPath()
  }
  return name
}

export function destination(projectDir: string, file: string, extension: '.zip' | '.mp4') {
  const path = resolve(file)
  const root = dirname(projectDir)
  if (root === dirname(root) || !path.endsWith(extension) || isInsideRoot(projectDir, path))
    return invalidPath()
  localName(root, path)
  return path
}

export function readRegular(path: string, limit: number) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) fail('SVML_ASSET_MISSING', '构建文件不存在')
  if (!stat.isFile() || stat.nlink !== 1) return invalidPath()
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const actual = fstatSync(fd)
    if (actual.ino !== stat.ino || actual.dev !== stat.dev || actual.nlink !== 1) return invalidPath()
    if (actual.size > limit) fail('SOURCE_TOO_LARGE', '构建文件超出大小上限')
    const bytes = readFileSync(fd)
    if (bytes.length !== actual.size) fail('MEDIA_INVALID', '读取时文件发生变化')
    return bytes
  } finally {
    closeSync(fd)
  }
}

export type ProjectFiles = { projectDir: string; runPath: string; runtime: string; names: string[] }

function dependency(path: string, extension: RegExp) {
  if (!/^\.\/[\w./-]+$/u.test(path) || path.includes('..') || !extension.test(path)) return invalidPath()
  return path
}

function collectFiles(projectDir: string, runPath: string, runtime: string) {
  const files = new Map<string, Buffer>()
  let remaining = MAX_CANVAS_ARCHIVE_BYTES
  function add(path: string, limit: number) {
    const name = localName(projectDir, resolve(projectDir, path))
    const prior = files.get(name)
    if (prior) return prior
    const bytes = readRegular(resolve(projectDir, name), Math.min(remaining, limit))
    remaining -= bytes.length
    files.set(name, bytes)
    return bytes
  }
  const run = parseXml(add(runPath, 256 * 1024).toString('utf8')).root
  const author = run.children.find((node) => node.name === 'author')
  if (!author) fail('SVML_INVALID', 'SVRun 缺少 author')
  const source = add(dependency(attrRequired(author, 'source'), /\.svml$/iu), 1024 * 1024)
  const document = parseXml(source.toString('utf8')).root
  for (const node of document.children) {
    if (node.name === 'media:Image')
      add(dependency(attrRequired(node, 'src'), /\.(png|jpe?g)$/iu), 16 * 1024 * 1024)
    if (node.name === 'import' && attrText(node, 'as') === 'recipes')
      add(dependency(attrRequired(node, 'source'), /\.svs$/iu), 1024 * 1024)
  }
  if (!lstatSync(resolve(projectDir, runtime), { throwIfNoEntry: false }))
    fail('CLI_ERROR', RUNTIME_MISSING_MESSAGE)
  add(runtime, 1024 * 1024)
  return files
}

export function stageProject(
  file: string,
  project: string | undefined,
  profile: string | undefined,
  stage: string,
) {
  const { file: runPath, projectDir } = locateProjectFile(file, project)
  const runtime = localName(projectDir, runtimePathFor(projectDir, profile))
  if (!runPath.endsWith('.svrun') || !runtime.endsWith('.json')) return invalidPath()
  const files = collectFiles(projectDir, runPath, runtime)
  const names = [...files.keys()].sort()
  for (const [name, data] of files) {
    const path = resolve(stage, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, data, { flag: 'wx' })
  }
  const inputs = { projectDir, runPath, runtime, names }
  return {
    inputs,
    run: resolve(stage, relative(projectDir, runPath)),
    projectSha256: projectDigest(names.map((name) => ({ name, data: files.get(name)! }))),
  }
}

function projectDigest(files: { name: string; data: Buffer }[]) {
  return digest(JSON.stringify(files.map(({ name, data }) => [name, digest(data)])))
}

export function verifiedEntries(inputs: ProjectFiles, expected: string) {
  const { projectDir, names } = inputs
  let remaining = MAX_CANVAS_ARCHIVE_BYTES
  const files = names.map((name) => {
    const path = resolve(projectDir, name)
    localName(projectDir, path)
    const data = readRegular(path, remaining)
    remaining -= data.length
    return { name, data }
  })
  if (projectDigest(files) !== expected) fail('SVML_INVALID', '工程内容已变更，请重新构建')
  return files.map(({ name, data }) => ({ name: 'project/' + name, data }))
}

export function programDigest(program: RenderProgram, targets: string[]) {
  const { projectDir, tracks, ...rest } = program
  const relativeTracks = tracks.map((track) => ({
    ...track,
    clips: track.clips.map((clip) => ({
      ...clip,
      imagePath: relative(projectDir, clip.imagePath),
    })),
  }))
  return digest(JSON.stringify({ targets, ...rest, tracks: relativeTracks }))
}
