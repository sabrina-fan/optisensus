import { existsSync, readFileSync, statSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'
import { fail } from './errors.ts'
import { parseRecipeSheet, type RecipeSheet } from './recipes.ts'
import {
  assertOnlyChildren,
  elementChildren,
  indexElements,
  MAX_CANVAS_SIDE,
  parsePositiveInt,
  parseSeconds,
  requireRef,
  requireSingle,
  splitRef,
  type ImageInfo,
  type NormalizeInfo,
  type RenderFrameRect,
  type RenderMotionPose,
  type StillInfo,
  type TimelineInfo,
} from './svml-model.ts'
import {
  attrOptionalNumber,
  attrRangePercent,
  attrRef,
  attrRequired,
  attrText,
  type XmlElement,
} from './xml.ts'

const KNOWN_TAGS = new Set([
  'import',
  'space:Canvas',
  'time:Clock',
  'space:Frame',
  'space:Extent',
  'media:Image',
  'mediaop:StillVideo',
  'mediaop:Normalize',
  'time:Timeline',
  'visual:Motion',
  'visual:Track',
  'film:Film',
  'html:Video',
])

export function rootChildren(root: XmlElement): XmlElement[] {
  for (const child of root.children) {
    if (!KNOWN_TAGS.has(child.name)) fail('SVML_UNSUPPORTED', `不支持的 SVML 元素：<${child.name}>`)
  }
  return root.children
}

export function tags(children: readonly XmlElement[], name: string): XmlElement[] {
  return children.filter((child) => child.name === name)
}

function resolveInside(projectDir: string, source: string): string {
  if (!/^\.\/[\w./-]+$/u.test(source) || source.includes('..')) {
    fail('SVML_INVALID', `资源路径不合法：${source}`)
  }
  const full = resolve(projectDir, source)
  const rel = relative(projectDir, full)
  if (rel.startsWith('..') || isAbsolute(rel)) fail('SVML_INVALID', `资源路径越出项目：${source}`)
  return full
}

export function parseRecipes(
  children: readonly XmlElement[],
  projectDir: string,
): { sheet: RecipeSheet; source: string } {
  const recipeImport = tags(children, 'import').find((entry) => attrText(entry, 'as') === 'recipes')
  if (recipeImport === undefined) fail('SVML_INVALID', 'SVML 缺少 recipes 导入')
  const source = attrRequired(recipeImport, 'source')
  const path = resolveInside(projectDir, source)
  if (!existsSync(path)) fail('SVML_ASSET_MISSING', `缺少 SVS 配方文件：${source}`)
  return { sheet: parseRecipeSheet(readFileSync(path, 'utf8')), source }
}

export function parseImages(elements: readonly XmlElement[], projectDir: string): Map<string, ImageInfo> {
  const map = indexElements(elements, 'Image')
  const images = new Map<string, ImageInfo>()
  for (const [id, element] of map) {
    const src = attrRequired(element, 'src')
    const path = resolveInside(projectDir, src)
    if (!existsSync(path) || !statSync(path).isFile()) fail('SVML_ASSET_MISSING', `缺少媒体素材：${src}`)
    images.set(id, { id, src, path })
  }
  return images
}

export function parseFrames(elements: readonly XmlElement[], canvasId: string): Map<string, RenderFrameRect> {
  const map = indexElements(elements, 'Frame')
  const frames = new Map<string, RenderFrameRect>()
  for (const [id, element] of map) {
    requireRef(attrRef(element, 'within'), canvasId, 'bounds', 'Frame within')
    const rect: RenderFrameRect = {
      left: attrRangePercent(element, 'left'),
      top: attrRangePercent(element, 'top'),
      right: attrRangePercent(element, 'right'),
      bottom: attrRangePercent(element, 'bottom'),
    }
    if (rect.left >= rect.right || rect.top >= rect.bottom) {
      fail('SVML_INVALID', `Frame ${id} 范围必须形成正区域`)
    }
    frames.set(id, rect)
  }
  return frames
}

export function parseExtents(elements: readonly XmlElement[]): Set<string> {
  const map = indexElements(elements, 'Extent')
  for (const element of map.values()) {
    parsePositiveInt(attrText(element, 'width'), 'Extent width', MAX_CANVAS_SIDE)
    parsePositiveInt(attrText(element, 'height'), 'Extent height', MAX_CANVAS_SIDE)
  }
  return new Set(map.keys())
}

function imageFromRef(ref: string, images: Map<string, ImageInfo>, label: string): ImageInfo {
  const image = images.get(splitRef(ref).base)
  if (image === undefined) fail('SVML_INVALID', `${label} 引用了未知图片：${ref}`)
  return image
}

export function parseStills(
  elements: readonly XmlElement[],
  images: Map<string, ImageInfo>,
  clockId: string,
): Map<string, StillInfo> {
  const map = indexElements(elements, 'StillVideo')
  const stills = new Map<string, StillInfo>()
  for (const [id, element] of map) {
    const image = imageFromRef(attrRef(element, 'source'), images, `StillVideo ${id}`)
    requireRef(attrRef(element, 'clock'), clockId, undefined, 'StillVideo clock')
    stills.set(id, {
      id,
      imageId: image.id,
      durationSeconds: parseSeconds(attrRequired(element, 'duration'), 'StillVideo'),
    })
  }
  return stills
}

export function parseNormalizes(
  elements: readonly XmlElement[],
  stills: Map<string, StillInfo>,
  clockId: string,
): Map<string, NormalizeInfo> {
  const map = indexElements(elements, 'Normalize')
  const normalizes = new Map<string, NormalizeInfo>()
  for (const [id, element] of map) {
    const source = attrRef(element, 'source')
    const parsed = splitRef(source)
    const still = stills.get(parsed.base)
    if (still === undefined || parsed.port !== 'video') {
      fail('SVML_INVALID', `Normalize ${id} 引用了未知静止视频：${source}`)
    }
    requireRef(attrRef(element, 'clock'), clockId, undefined, 'Normalize clock')
    normalizes.set(id, { id, stillId: still.id, extentSeconds: still.durationSeconds })
  }
  return normalizes
}

export function parseTimelines(
  elements: readonly XmlElement[],
  normalizes: Map<string, NormalizeInfo>,
  clockId: string,
): Map<string, TimelineInfo> {
  const map = indexElements(elements, 'Timeline')
  const timelines = new Map<string, TimelineInfo>()
  for (const [id, element] of map) {
    requireRef(attrRef(element, 'clock'), clockId, undefined, 'Timeline clock')
    assertOnlyChildren(element, ['time:Window'])
    const window = requireSingle(elementChildren(element, 'time:Window'), `Timeline ${id} 时间窗`)
    const windowId = attrRequired(window, 'id')
    if (attrRequired(window, 'from') !== 'start') fail('SVML_INVALID', `Window ${windowId} from 必须为 start`)
    const forRef = attrRef(window, 'for')
    const normalize = normalizes.get(splitRef(forRef).base)
    if (normalize === undefined || splitRef(forRef).port !== 'extent') {
      fail('SVML_INVALID', `Window ${windowId} 引用了未知范围：${forRef}`)
    }
    requireRef(attrRequired(element, 'end'), windowId, 'end', 'Timeline end')
    timelines.set(id, {
      id,
      windowId,
      durationSeconds: normalize.extentSeconds,
      stillId: normalize.stillId,
      normalizeId: normalize.id,
    })
  }
  return timelines
}

function parseEasing(raw: string | undefined): 'linear' | 'ease-in' | 'ease-out' {
  if (raw === undefined || raw === 'linear') return 'linear'
  if (raw === 'ease-in' || raw === 'ease-out') return raw
  return fail('SVML_INVALID', `不支持的缓动：${raw}`)
}

function parsePose(element: XmlElement): RenderMotionPose {
  const at = attrRequired(element, 'at')
  if (!/^(?:start|end|\d+f|end-\d+f)$/u.test(at)) fail('SVML_INVALID', `Pose at 不合法：${at}`)
  return {
    at,
    y: attrOptionalNumber(element, 'y', -10000, 10000),
    opacity: attrOptionalNumber(element, 'opacity', 0, 1),
    easing: parseEasing(attrText(element, 'easing')),
  }
}

export function parseMotions(elements: readonly XmlElement[]): Record<string, RenderMotionPose[]> {
  const map = indexElements(elements, 'Motion')
  const motions: Record<string, RenderMotionPose[]> = {}
  for (const [id, element] of map) {
    const poses = elementChildren(element, 'visual:Pose').map(parsePose)
    assertOnlyChildren(element, ['visual:Pose'])
    if (poses.length < 2) fail('SVML_INVALID', `Motion ${id} 至少需要两个关键帧`)
    motions[id] = poses
  }
  return motions
}
