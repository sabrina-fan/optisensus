import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import { fail } from './errors.ts'
import { recipeEntry, type RecipeSheet } from './recipes.ts'
import {
  MAX_CANVAS_SIDE,
  MAX_FRAME_COUNT,
  MAX_REFRESH_RATE,
  locateProjectFile,
  parsePositiveInt,
  parseRangeInt,
  parseSeconds,
  requireRef,
  requireSingle,
  splitRef,
  type ImageInfo,
  type NormalizeInfo,
  type RenderClip,
  type RenderFrameRect,
  type RenderMotionPose,
  type RenderProgram,
  type RenderTrack,
  type StillInfo,
  type TimelineInfo,
} from './svml-model.ts'
import {
  parseExtents,
  parseFrames,
  parseImages,
  parseMotions,
  parseNormalizes,
  parseRecipes,
  parseStills,
  parseTimelines,
  rootChildren,
  tags,
} from './svml-elements.ts'
import { attrRef, attrRefOptional, attrRequired, attrText, parseXml, type XmlElement } from './xml.ts'

const MAX_SVML_BYTES = 1024 * 1024

type ResolveContext = {
  projectDir: string
  canvas: { id: string; width: number; height: number }
  clock: { id: string; frameRate: number }
  images: Map<string, ImageInfo>
  frames: Map<string, RenderFrameRect>
  extents: Set<string>
  stills: Map<string, StillInfo>
  normalizes: Map<string, NormalizeInfo>
  timelines: Map<string, TimelineInfo>
  motions: Record<string, RenderMotionPose[]>
  recipes: RecipeSheet
  recipeSource: string
}

function recipeKey(ref: string, label: string): string {
  if (!ref.startsWith('recipes.')) fail('SVML_INVALID', `${label}必须引用 recipes：${ref}`)
  return ref.slice('recipes.'.length)
}

function requireClipImage(id: string, imageRef: string, images: Map<string, ImageInfo>): ImageInfo {
  const image = images.get(splitRef(imageRef).base)
  if (image === undefined) fail('SVML_INVALID', `Clip ${id} 引用了未知图片：${imageRef}`)
  return image
}

function requireClipExtent(id: string, extentRef: string, extents: Set<string>): void {
  if (!extents.has(splitRef(extentRef).base)) {
    fail('SVML_INVALID', `Clip ${id} 引用了未知 Extent：${extentRef}`)
  }
}

function requireClipWindow(id: string, duringRef: string, timelineId: string): string {
  const during = splitRef(duringRef)
  if (during.port !== 'window' || during.base !== timelineId) {
    fail('SVML_INVALID', `Clip ${id} during 必须引用当前时间线窗口：${duringRef}`)
  }
  return during.base
}

function requireClipFrame(
  id: string,
  frameRef: string,
  frames: Map<string, RenderFrameRect>,
): RenderFrameRect {
  const frame = frames.get(splitRef(frameRef).base)
  if (frame === undefined) fail('SVML_INVALID', `Clip ${id} 引用了未知 Frame：${frameRef}`)
  return frame
}

function clipFit(id: string, raw: string): 'cover' | 'contain' {
  if (raw !== 'cover' && raw !== 'contain') fail('SVML_INVALID', `Clip ${id} fit 不合法：${raw}`)
  return raw
}

function clipMotionId(
  id: string,
  element: XmlElement,
  motions: Record<string, RenderMotionPose[]>,
): string | undefined {
  const motionRef = attrRefOptional(element, 'motion')
  if (motionRef === undefined) return undefined
  const motionId = splitRef(motionRef).base
  if (motions[motionId] === undefined) fail('SVML_INVALID', `Clip ${id} 引用了未知 Motion：${motionRef}`)
  return motionId
}

function parseClip(
  element: XmlElement,
  timelineId: string,
  ctx: ResolveContext,
  seen: Set<string>,
): RenderClip {
  const id = attrRequired(element, 'id')
  if (seen.has(id)) fail('SVML_INVALID', `Clip 标识重复：${id}`)
  seen.add(id)
  const imageRef = attrRef(element, 'image')
  const image = requireClipImage(id, imageRef, ctx.images)
  const extentRef = attrRef(element, 'extent')
  requireClipExtent(id, extentRef, ctx.extents)
  const slot = requireClipWindow(id, attrRef(element, 'during'), timelineId)
  const frameRef = attrRef(element, 'frame')
  const frame = requireClipFrame(id, frameRef, ctx.frames)
  const treatment = recipeKey(attrRef(element, 'treatment'), `Clip ${id} treatment`)
  recipeEntry(ctx.recipes, treatment)
  const fit = clipFit(id, attrRequired(element, 'fit'))
  const motionId = clipMotionId(id, element, ctx.motions)
  return {
    id,
    slot,
    imageId: image.id,
    imagePath: image.path,
    frame,
    z: parseRangeInt(attrRequired(element, 'z'), 'Clip z', 0, 1000),
    fit,
    treatment,
    motionId,
  }
}

function parseTracks(elements: readonly XmlElement[], ctx: ResolveContext): RenderTrack[] {
  const seenTracks = new Set<string>()
  const seenClips = new Set<string>()
  const tracks: RenderTrack[] = []
  for (const element of elements) {
    const id = attrRequired(element, 'id')
    if (seenTracks.has(id)) fail('SVML_INVALID', `Track 标识重复：${id}`)
    seenTracks.add(id)
    const timelineRef = attrRef(element, 'timeline')
    const timelineId = splitRef(timelineRef).base
    if (splitRef(timelineRef).port !== 'timeline' || !ctx.timelines.has(timelineId)) {
      fail('SVML_INVALID', `Track ${id} 引用了未知时间线：${timelineRef}`)
    }
    if (element.children.length === 0) fail('SVML_INVALID', `Track ${id} 至少需要一个 Clip`)
    for (const child of element.children) {
      if (child.name !== 'visual:Clip') fail('SVML_UNSUPPORTED', `不支持的 Track 子元素：<${child.name}>`)
    }
    const clips = element.children.map((child) => parseClip(child, timelineId, ctx, seenClips))
    tracks.push({ id, timelineId, clips })
  }
  if (tracks.length === 0) fail('SVML_INVALID', 'SVML 至少需要一条视觉轨道')
  return tracks
}

type FilmInfo = {
  id: string
  appearance: string
  background: string
  timelineId: string
  trackIds: string[]
}

function parseFilmTimeline(id: string, element: XmlElement, ctx: ResolveContext): string {
  const timelineRef = attrRef(element, 'timeline')
  const timelineId = splitRef(timelineRef).base
  if (splitRef(timelineRef).port !== 'timeline' || !ctx.timelines.has(timelineId)) {
    fail('SVML_INVALID', `Film ${id} 引用了未知时间线：${timelineRef}`)
  }
  return timelineId
}

function parseFilmBackground(id: string, appearance: string, recipes: RecipeSheet): string {
  const entry = recipeEntry(recipes, appearance)
  const background = entry.background
  if (background === undefined || background.length === 0) {
    fail('SVML_INVALID', `Film ${id} 外观 ${appearance} 缺少 background`)
  }
  return background
}

function assertFilmChildren(element: XmlElement): void {
  for (const child of element.children) {
    if (child.name !== 'film:Track') fail('SVML_UNSUPPORTED', `不支持的 Film 子元素：<${child.name}>`)
  }
}

function filmTrackId(id: string, element: XmlElement, tracks: Map<string, RenderTrack>): string {
  const source = attrRef(element, 'source')
  const trackId = splitRef(source).base
  if (splitRef(source).port !== 'visual' || !tracks.has(trackId)) {
    fail('SVML_INVALID', `Film ${id} 引用了未知轨道：${source}`)
  }
  return trackId
}

function addFilmTrack(
  id: string,
  trackId: string,
  timelineId: string,
  tracks: Map<string, RenderTrack>,
  trackIds: string[],
): void {
  if (tracks.get(trackId)?.timelineId !== timelineId) {
    fail('SVML_INVALID', `Film ${id} 轨道 ${trackId} 时间线不一致`)
  }
  if (trackIds.includes(trackId)) fail('SVML_INVALID', `Film ${id} 轨道重复：${trackId}`)
  trackIds.push(trackId)
}

function parseFilmTracks(
  id: string,
  element: XmlElement,
  tracks: Map<string, RenderTrack>,
  timelineId: string,
): string[] {
  assertFilmChildren(element)
  const trackIds: string[] = []
  for (const child of element.children) {
    const trackId = filmTrackId(id, child, tracks)
    addFilmTrack(id, trackId, timelineId, tracks, trackIds)
  }
  if (trackIds.length === 0) fail('SVML_INVALID', `Film ${id} 至少需要一条轨道引用`)
  return trackIds
}

function parseFilm(element: XmlElement, ctx: ResolveContext, tracks: Map<string, RenderTrack>): FilmInfo {
  const id = attrRequired(element, 'id')
  requireRef(attrRef(element, 'canvas'), ctx.canvas.id, 'canvas', `Film ${id} canvas`)
  const timelineId = parseFilmTimeline(id, element, ctx)
  const appearance = recipeKey(attrRef(element, 'appearance'), `Film ${id} appearance`)
  const background = parseFilmBackground(id, appearance, ctx.recipes)
  const trackIds = parseFilmTracks(id, element, tracks, timelineId)
  return { id, appearance, background, timelineId, trackIds }
}

type VideoInfo = { id: string; compositionId: string; timelineId: string }

function parseVideo(element: XmlElement, film: FilmInfo, ctx: ResolveContext): VideoInfo {
  const id = attrRequired(element, 'id')
  const composition = attrRef(element, 'composition')
  if (splitRef(composition).port !== 'composition' || splitRef(composition).base !== film.id) {
    fail('SVML_INVALID', `Video ${id} composition 必须引用当前 Film：${composition}`)
  }
  const timeline = attrRef(element, 'timeline')
  if (splitRef(timeline).port !== 'timeline' || splitRef(timeline).base !== film.timelineId) {
    fail('SVML_INVALID', `Video ${id} timeline 与 Film 不一致：${timeline}`)
  }
  if (!ctx.timelines.has(film.timelineId)) fail('SVML_INVALID', `Video ${id} 引用了未知时间线`)
  return { id, compositionId: film.id, timelineId: film.timelineId }
}

function countReferences(root: XmlElement): number {
  let count = 0
  const visit = (element: XmlElement): void => {
    for (const attr of Object.values(element.attrs)) if (attr.reference) count += 1
    for (const child of element.children) visit(child)
  }
  visit(root)
  return count
}

function frameRateForClock(clock: XmlElement): { id: string; frameRate: number } {
  return {
    id: attrRequired(clock, 'id'),
    frameRate: parsePositiveInt(attrText(clock, 'frame-rate'), 'Clock frame-rate', MAX_REFRESH_RATE),
  }
}

function canvasFromElement(element: XmlElement): { id: string; width: number; height: number } {
  return {
    id: attrRequired(element, 'id'),
    width: parsePositiveInt(attrText(element, 'width'), 'Canvas width', MAX_CANVAS_SIDE),
    height: parsePositiveInt(attrText(element, 'height'), 'Canvas height', MAX_CANVAS_SIDE),
  }
}

function buildTrackMap(tracks: readonly RenderTrack[]): Map<string, RenderTrack> {
  return new Map(tracks.map((track) => [track.id, track]))
}

function loadSvmlSource(source: string, projectDir: string, sourceFile: string): RenderProgram {
  if (Buffer.byteLength(source, 'utf8') > MAX_SVML_BYTES) fail('SVML_INVALID', 'SVML 文件超过大小上限')
  const document = parseXml(source)
  const using = document.processing.find((entry) => entry.name === 'svml')
  if (using === undefined || using.value !== 'using="@hypit/markup@1"') {
    fail('SVML_INVALID', 'SVML 缺少 @hypit/markup@1 头部')
  }
  if (document.root.name !== 'svml') fail('SVML_INVALID', 'SVML 根元素必须是 <svml>')
  const children = rootChildren(document.root)
  const canvas = canvasFromElement(requireSingle(tags(children, 'space:Canvas'), 'Canvas'))
  const clock = frameRateForClock(requireSingle(tags(children, 'time:Clock'), 'Clock'))
  const recipeImport = parseRecipes(children, projectDir)
  const recipes = recipeImport.sheet
  const images = parseImages(tags(children, 'media:Image'), projectDir)
  const stills = parseStills(tags(children, 'mediaop:StillVideo'), images, clock.id)
  const ctx: ResolveContext = {
    projectDir,
    canvas,
    clock,
    images,
    frames: parseFrames(tags(children, 'space:Frame'), canvas.id),
    extents: parseExtents(tags(children, 'space:Extent')),
    stills,
    normalizes: parseNormalizes(tags(children, 'mediaop:Normalize'), stills, clock.id),
    timelines: new Map(),
    motions: parseMotions(tags(children, 'visual:Motion')),
    recipes,
    recipeSource: recipeImport.source,
  }
  ctx.timelines = parseTimelines(tags(children, 'time:Timeline'), ctx.normalizes, clock.id)
  return assembleProgram(children, ctx, document.root, sourceFile)
}

function assembleProgram(
  children: readonly XmlElement[],
  ctx: ResolveContext,
  root: XmlElement,
  sourceFile: string,
): RenderProgram {
  const tracks = parseTracks(tags(children, 'visual:Track'), ctx)
  const film = parseFilm(requireSingle(tags(children, 'film:Film'), 'Film'), ctx, buildTrackMap(tracks))
  const video = parseVideo(requireSingle(tags(children, 'html:Video'), 'Video'), film, ctx)
  const timeline = ctx.timelines.get(film.timelineId)
  if (timeline === undefined) fail('SVML_INVALID', `Film 引用了未知时间线：${film.timelineId}`)
  const durationSeconds = parseSeconds(`${timeline.durationSeconds}s`, 'Timeline')
  const frameCount = Math.round(durationSeconds * ctx.clock.frameRate)
  if (frameCount < 1 || frameCount > MAX_FRAME_COUNT) {
    fail('SVML_INVALID', `时间线帧数不合法：${frameCount}`)
  }
  const clipCount = tracks.reduce((total, track) => total + track.clips.length, 0)
  return {
    sourceFile,
    projectDir: ctx.projectDir,
    canvas: ctx.canvas,
    clock: ctx.clock,
    timeline: {
      id: timeline.id,
      windowId: timeline.windowId,
      durationSeconds,
      frameCount,
      stillId: timeline.stillId,
      normalizeId: timeline.normalizeId,
    },
    film: {
      id: film.id,
      background: film.background,
      appearance: film.appearance,
      trackIds: film.trackIds,
    },
    video,
    tracks,
    motions: ctx.motions,
    recipes: ctx.recipes,
    recipeSource: ctx.recipeSource,
    counts: {
      units: tracks.length + ctx.timelines.size,
      assets: ctx.images.size,
      modules:
        2 +
        ctx.images.size +
        ctx.stills.size +
        ctx.normalizes.size +
        ctx.timelines.size +
        Object.keys(ctx.motions).length +
        tracks.length +
        clipCount +
        2,
      outputCount: countReferences(root),
    },
  }
}

export function loadSvmlFile(
  filePath: string,
  options: { projectDir?: string | undefined } = {},
): RenderProgram {
  const located = locateProjectFile(filePath, options.projectDir)
  if (!existsSync(located.file) || !statSync(located.file).isFile()) {
    fail('SVML_INVALID', `找不到 SVML 文件：${filePath}`)
  }
  const source = readFileSync(located.file, 'utf8')
  return loadSvmlSource(source, located.projectDir, basename(located.file))
}
