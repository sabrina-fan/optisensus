import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, isAbsolute, resolve } from 'node:path'
import { fail } from './errors.ts'
import type { RecipeSheet } from './recipes.ts'
import type { XmlElement } from './xml.ts'

export const MAX_CANVAS_SIDE = 4096
export const MAX_REFRESH_RATE = 120
export const MAX_FRAME_COUNT = 3600

export type RenderMotionPose = {
  at: string
  y: number
  opacity: number
  easing: 'linear' | 'ease-in' | 'ease-out'
}

export type RenderFrameRect = {
  left: number
  top: number
  right: number
  bottom: number
}

export type RenderClip = {
  id: string
  slot: string
  imageId: string
  imagePath: string
  frame: RenderFrameRect
  z: number
  fit: 'cover' | 'contain'
  treatment: string
  motionId: string | undefined
}

export type RenderTrack = {
  id: string
  timelineId: string
  clips: RenderClip[]
}

export type RenderProgram = {
  sourceFile: string
  projectDir: string
  canvas: { id: string; width: number; height: number }
  clock: { id: string; frameRate: number }
  timeline: {
    id: string
    windowId: string
    durationSeconds: number
    frameCount: number
    stillId: string
    normalizeId: string
  }
  film: { id: string; background: string; appearance: string; trackIds: string[] }
  video: { id: string; compositionId: string; timelineId: string }
  tracks: RenderTrack[]
  motions: Record<string, RenderMotionPose[]>
  recipes: RecipeSheet
  recipeSource: string
  counts: { units: number; assets: number; modules: number; outputCount: number }
}

export type ImageInfo = { id: string; src: string; path: string }
export type StillInfo = { id: string; imageId: string; durationSeconds: number }
export type NormalizeInfo = { id: string; stillId: string; extentSeconds: number }
export type TimelineInfo = {
  id: string
  windowId: string
  durationSeconds: number
  stillId: string
  normalizeId: string
}

export function splitRef(ref: string): { base: string; port: string | undefined } {
  const dot = ref.indexOf('.')
  if (dot < 0) return { base: ref, port: undefined }
  return { base: ref.slice(0, dot), port: ref.slice(dot + 1) }
}

export function requireRef(
  ref: string,
  expectedBase: string,
  expectedPort: string | undefined,
  label: string,
): void {
  const { base, port } = splitRef(ref)
  if (base !== expectedBase || (expectedPort !== undefined && port !== expectedPort)) {
    fail('SVML_INVALID', `${label}引用不合法：${ref}`)
  }
}

export function parsePositiveInt(raw: string | undefined, label: string, max: number): number {
  const value = Number(raw)
  if (!Number.isInteger(value) || value <= 0 || value > max) {
    fail('SVML_INVALID', `${label}不合法：${String(raw)}`)
  }
  return value
}

export function parseRangeInt(raw: string | undefined, label: string, min: number, max: number): number {
  const value = Number(raw)
  if (!Number.isInteger(value) || value < min || value > max) {
    fail('SVML_INVALID', `${label}不合法：${String(raw)}`)
  }
  return value
}

export function parseSeconds(raw: string, label: string): number {
  const match = /^(\d+(?:\.\d+)?)s$/u.exec(raw)
  const value = Number(match?.[1])
  if (!Number.isFinite(value) || value <= 0 || value > 300) {
    fail('SVML_INVALID', `${label}时长不合法：${raw}`)
  }
  return value
}

export function requireSingle<T>(items: readonly T[], label: string): T {
  const first = items[0]
  if (first === undefined || items.length !== 1) fail('SVML_INVALID', `${label}必须且只能声明一次`)
  return first
}

export function indexElements(elements: readonly XmlElement[], kind: string): Map<string, XmlElement> {
  const map = new Map<string, XmlElement>()
  for (const element of elements) {
    const id = attrId(element)
    if (map.has(id)) fail('SVML_INVALID', `${kind} 标识重复：${id}`)
    map.set(id, element)
  }
  return map
}

function attrId(element: XmlElement): string {
  const id = element.attrs.id?.value
  if (id === undefined || id.length === 0) fail('SVML_INVALID', `<${element.name}> 缺少属性 id`)
  return id
}

export function elementChildren(parent: XmlElement, name: string): XmlElement[] {
  return parent.children.filter((child) => child.name === name)
}

export function assertOnlyChildren(parent: XmlElement, allowed: readonly string[]): void {
  for (const child of parent.children) {
    if (!allowed.includes(child.name)) fail('SVML_UNSUPPORTED', `不支持的 SVML 元素：<${child.name}>`)
  }
}

function findProjectRoot(startDir: string): string | undefined {
  let current = resolve(startDir)
  for (let depth = 0; depth < 20; depth += 1) {
    const candidate = resolve(current, 'package.json')
    if (existsSync(candidate)) {
      try {
        const parsed = JSON.parse(readFileSync(candidate, 'utf8')) as { hypit?: { project?: unknown } }
        if (parsed.hypit?.project === true) return current
      } catch {
        // 无效 package.json 不视为 Hypit 项目
      }
    }
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  return undefined
}

const PROJECT_MISSING =
  'No Hypit project was found; run inside a package.json with hypit.project set to true, or pass --project <directory>'

function resolveProjectDir(projectDir: string | undefined, sourceFile: string): string {
  if (projectDir !== undefined) {
    const candidate = resolve(projectDir)
    if (!existsSync(candidate) || !statSync(candidate).isDirectory()) fail('CLI_ERROR', PROJECT_MISSING)
    return candidate
  }
  const found = findProjectRoot(dirname(resolve(sourceFile)))
  if (found === undefined) fail('CLI_ERROR', PROJECT_MISSING)
  return found
}

export function locateProjectFile(
  filePath: string,
  projectDir: string | undefined,
): { file: string; projectDir: string } {
  const absoluteFile = isAbsolute(filePath) ? filePath : resolve(process.cwd(), filePath)
  const resolvedProject = resolveProjectDir(projectDir, absoluteFile)
  return { file: absoluteFile, projectDir: resolvedProject }
}
