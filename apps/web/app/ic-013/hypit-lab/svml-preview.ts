import {
  attrRef,
  attrRefOptional,
  attrText,
  attrTextOptional,
  countReferenceAttrs,
  elementsNamed,
  markupFail,
  parseMiniXml,
  PreviewMarkupError,
  requireSingleElement,
  splitPreviewRef,
  type MiniElement,
} from './mini-xml.ts'
import { failInvalid, parseIntegerAttr, parseNumberAttr, parsePercentAttr } from './svml-common.ts'
import type {
  PreviewClip,
  PreviewCompileResult,
  PreviewCounts,
  PreviewFrame,
  PreviewImage,
  PreviewPose,
  PreviewProject,
  PreviewRecipes,
  PreviewTrack,
} from './svml-types.ts'
import { parseRecipesSheet } from './svs-recipes.ts'

const MAX_CANVAS_SIDE = 8192
const MAX_REFRESH_RATE = 240
const MAX_FRAME_COUNT = 3600
const DURATION_PATTERN = /^\d+(?:\.\d+)?s$/u
const POSE_PATTERN = /^(?:start|end|\d+f|end-\d+f)$/u
const EASINGS = new Set(['linear', 'ease-in', 'ease-out'])

type TrackContext = {
  timelineId: string
  images: Map<string, PreviewImage>
  frames: Map<string, PreviewFrame>
  extents: Set<string>
  recipes: PreviewRecipes
  motions: Record<string, PreviewPose[]>
  seenClips: Set<string>
}

function parseCanvas(root: MiniElement): { id: string; width: number; height: number } {
  const element = requireSingleElement(root, 'space:Canvas', 'Canvas')
  return {
    id: attrText(element, 'id'),
    width: parseIntegerAttr(element, 'width', 'Canvas width', 1, MAX_CANVAS_SIDE),
    height: parseIntegerAttr(element, 'height', 'Canvas height', 1, MAX_CANVAS_SIDE),
  }
}

function parseClock(root: MiniElement): { id: string; frameRate: number } {
  const element = requireSingleElement(root, 'time:Clock', 'Clock')
  return {
    id: attrText(element, 'id'),
    frameRate: parseIntegerAttr(element, 'frame-rate', 'Clock frame-rate', 1, MAX_REFRESH_RATE),
  }
}

function safeRelativeSource(raw: string, label: string): string {
  if (!raw.startsWith('./') || raw.includes('..') || raw.startsWith('/') || raw.includes('\\')) {
    return failInvalid(`${label} 必须是项目内相对路径：${raw}`)
  }
  return raw
}

function parseImages(root: MiniElement): Map<string, PreviewImage> {
  const images = new Map<string, PreviewImage>()
  for (const element of elementsNamed(root, 'media:Image')) {
    const id = attrText(element, 'id')
    if (images.has(id)) failInvalid(`Image 标识重复：${id}`)
    const src = safeRelativeSource(attrText(element, 'src'), `Image ${id} src`)
    images.set(id, { id, src })
  }
  return images
}

function parseExtents(root: MiniElement): Set<string> {
  const extents = new Set<string>()
  for (const element of elementsNamed(root, 'space:Extent')) extents.add(attrText(element, 'id'))
  return extents
}

function parseFrames(root: MiniElement, canvasId: string): Map<string, PreviewFrame> {
  const frames = new Map<string, PreviewFrame>()
  for (const element of elementsNamed(root, 'space:Frame')) {
    const id = attrText(element, 'id')
    if (frames.has(id)) failInvalid(`Frame 标识重复：${id}`)
    const within = attrRef(element, 'within')
    if (splitPreviewRef(within).base !== canvasId)
      failInvalid(`Frame ${id} within 必须引用当前画布：${within}`)
    const frame: PreviewFrame = {
      id,
      left: parsePercentAttr(element, 'left', `Frame ${id} left`),
      top: parsePercentAttr(element, 'top', `Frame ${id} top`),
      right: parsePercentAttr(element, 'right', `Frame ${id} right`),
      bottom: parsePercentAttr(element, 'bottom', `Frame ${id} bottom`),
    }
    if (frame.left >= frame.right || frame.top >= frame.bottom) failInvalid(`Frame ${id} 区域不合法`)
    frames.set(id, frame)
  }
  return frames
}

function parseMotions(root: MiniElement): Record<string, PreviewPose[]> {
  const motions: Record<string, PreviewPose[]> = {}
  for (const element of elementsNamed(root, 'visual:Motion')) {
    const id = attrText(element, 'id')
    if (motions[id] !== undefined) failInvalid(`Motion 标识重复：${id}`)
    const poses: PreviewPose[] = []
    for (const poseElement of elementsNamed(element, 'visual:Pose')) {
      const at = attrText(poseElement, 'at')
      if (!POSE_PATTERN.test(at)) failInvalid(`Pose at 不合法：${at}`)
      const easing = attrTextOptional(poseElement, 'easing') ?? 'linear'
      if (!EASINGS.has(easing)) failInvalid(`不支持的缓动：${easing}`)
      poses.push({
        at,
        y: parseNumberAttr(poseElement, 'y', -10000, 10000),
        opacity: parseNumberAttr(poseElement, 'opacity', 0, 1),
        easing,
      })
    }
    if (poses.length < 2) failInvalid(`Motion ${id} 至少需要两个关键帧`)
    motions[id] = poses
  }
  return motions
}

function parseStill(
  root: MiniElement,
  images: Map<string, PreviewImage>,
  clockId: string,
): { stillId: string; durationSeconds: number } {
  const still = requireSingleElement(root, 'mediaop:StillVideo', 'StillVideo')
  const stillId = attrText(still, 'id')
  if (!images.has(splitPreviewRef(attrRef(still, 'source')).base)) {
    failInvalid(`StillVideo ${stillId} 引用了未知图片`)
  }
  if (splitPreviewRef(attrRef(still, 'clock')).base !== clockId)
    failInvalid(`StillVideo ${stillId} clock 不一致`)
  const durationRaw = attrText(still, 'duration')
  if (!DURATION_PATTERN.test(durationRaw)) failInvalid(`StillVideo 时长不合法：${durationRaw}`)
  const durationSeconds = Number(durationRaw.slice(0, -1))
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) failInvalid('StillVideo 时长必须为正数')
  return { stillId, durationSeconds }
}

function parseNormalize(root: MiniElement, stillId: string, clockId: string): string {
  const normalize = requireSingleElement(root, 'mediaop:Normalize', 'Normalize')
  const normalizeId = attrText(normalize, 'id')
  if (splitPreviewRef(attrRef(normalize, 'source')).base !== stillId)
    failInvalid('Normalize source 必须引用 StillVideo')
  if (splitPreviewRef(attrRef(normalize, 'clock')).base !== clockId) failInvalid('Normalize clock 不一致')
  return normalizeId
}

function parseTimeline(root: MiniElement, normalizeId: string, clockId: string): string {
  const timeline = requireSingleElement(root, 'time:Timeline', 'Timeline')
  if (splitPreviewRef(attrRef(timeline, 'clock')).base !== clockId) failInvalid('Timeline clock 不一致')
  const window = requireSingleElement(timeline, 'time:Window', 'Timeline Window')
  const windowId = attrText(window, 'id')
  if (attrText(window, 'from') !== 'start') failInvalid(`Window ${windowId} from 必须为 start`)
  const forRef = splitPreviewRef(attrRef(window, 'for'))
  if (forRef.base !== normalizeId || forRef.port !== 'extent') {
    failInvalid(`Window ${windowId} 引用了未知范围：${forRef.base}.${forRef.port ?? ''}`)
  }
  const endRef = splitPreviewRef(attrText(timeline, 'end'))
  if (endRef.base !== windowId || endRef.port !== 'end') failInvalid(`Timeline end 必须引用 ${windowId}.end`)
  return attrText(timeline, 'id')
}

function requireClipImage(ctx: TrackContext, id: string, raw: string): PreviewImage {
  const image = ctx.images.get(splitPreviewRef(raw).base)
  if (image === undefined) failInvalid(`Clip ${id} 引用了未知图片：${raw}`)
  return image
}

function requireClipDuring(ctx: TrackContext, id: string, raw: string): string {
  const ref = splitPreviewRef(raw)
  if (ref.port !== 'window' || ref.base !== ctx.timelineId) {
    failInvalid(`Clip ${id} during 必须引用当前时间线窗口：${raw}`)
  }
  return ref.base
}

function requireClipTreatment(ctx: TrackContext, id: string, raw: string): string {
  if (!raw.startsWith('recipes.')) failInvalid(`Clip ${id} treatment 必须引用 recipes：${raw}`)
  const treatment = raw.slice('recipes.'.length)
  if (ctx.recipes[treatment] === undefined) failInvalid(`Clip ${id} 引用了未知配方：${raw}`)
  return treatment
}

function clipFit(id: string, raw: string): string {
  if (raw !== 'cover' && raw !== 'contain') failInvalid(`Clip ${id} fit 不合法：${raw}`)
  return raw
}

function clipMotionId(ctx: TrackContext, id: string, raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined
  const base = splitPreviewRef(raw).base
  if (ctx.motions[base] === undefined) failInvalid(`Clip ${id} 引用了未知 Motion：${raw}`)
  return base
}

function parseClip(element: MiniElement, ctx: TrackContext): PreviewClip {
  const id = attrText(element, 'id')
  if (ctx.seenClips.has(id)) failInvalid(`Clip 标识重复：${id}`)
  ctx.seenClips.add(id)
  const image = requireClipImage(ctx, id, attrRef(element, 'image'))
  const extentRef = attrRef(element, 'extent')
  if (!ctx.extents.has(splitPreviewRef(extentRef).base))
    failInvalid(`Clip ${id} 引用了未知 Extent：${extentRef}`)
  const slot = requireClipDuring(ctx, id, attrRef(element, 'during'))
  const frameRef = attrRef(element, 'frame')
  const frame = ctx.frames.get(splitPreviewRef(frameRef).base)
  if (frame === undefined) failInvalid(`Clip ${id} 引用了未知 Frame：${frameRef}`)
  return {
    id,
    imageId: image.id,
    imageSrc: image.src,
    frameId: frame.id,
    frame,
    slot,
    treatment: requireClipTreatment(ctx, id, attrRef(element, 'treatment')),
    z: parseIntegerAttr(element, 'z', `Clip ${id} z`, 0, 1000),
    fit: clipFit(id, attrText(element, 'fit')),
    motionId: clipMotionId(ctx, id, attrRefOptional(element, 'motion')),
  }
}

function parseTracks(
  root: MiniElement,
  baseCtx: Omit<TrackContext, 'seenClips'>,
): { tracks: PreviewTrack[] } {
  const elements = elementsNamed(root, 'visual:Track')
  if (elements.length === 0) failInvalid('SVML 至少需要一条视觉轨道')
  const seenTracks = new Set<string>()
  const seenClips = new Set<string>()
  const tracks: PreviewTrack[] = []
  for (const element of elements) {
    const id = attrText(element, 'id')
    if (seenTracks.has(id)) failInvalid(`Track 标识重复：${id}`)
    seenTracks.add(id)
    const timelineRef = attrRef(element, 'timeline')
    const timeline = splitPreviewRef(timelineRef)
    if (timeline.port !== 'timeline' || timeline.base !== baseCtx.timelineId) {
      failInvalid(`Track ${id} 引用了未知时间线：${timelineRef}`)
    }
    const clipElements = elementsNamed(element, 'visual:Clip')
    if (clipElements.length === 0) failInvalid(`Track ${id} 至少需要一个 Clip`)
    if (clipElements.length !== element.children.length) failInvalid(`Track ${id} 含不支持的子元素`)
    const ctx: TrackContext = { ...baseCtx, timelineId: timeline.base, seenClips }
    tracks.push({ id, timelineId: timeline.base, clips: clipElements.map((child) => parseClip(child, ctx)) })
  }
  return { tracks }
}

function parseFilmTrack(
  child: MiniElement,
  filmId: string,
  timelineId: string,
  tracks: Map<string, PreviewTrack>,
  trackIds: string[],
): string {
  const source = attrRef(child, 'source')
  const ref = splitPreviewRef(source)
  if (ref.port !== 'visual') failInvalid(`Film ${filmId} 引用了未知轨道：${source}`)
  const track = tracks.get(ref.base)
  if (track === undefined) failInvalid(`Film ${filmId} 引用了未知轨道：${source}`)
  if (track.timelineId !== timelineId) failInvalid(`Film ${filmId} 轨道 ${ref.base} 时间线不一致`)
  if (trackIds.includes(ref.base)) failInvalid(`Film ${filmId} 轨道重复：${ref.base}`)
  return ref.base
}

function parseFilmLook(
  element: MiniElement,
  id: string,
  recipes: PreviewRecipes,
): { appearance: string; background: string } {
  const appearanceRef = attrRef(element, 'appearance')
  if (!appearanceRef.startsWith('recipes.'))
    failInvalid(`Film ${id} appearance 必须引用 recipes：${appearanceRef}`)
  const appearance = appearanceRef.slice('recipes.'.length)
  const background = recipes[appearance]?.background
  if (background === undefined || background.length === 0) {
    failInvalid(`Film ${id} 外观 ${appearance} 缺少 background`)
  }
  return { appearance, background }
}

function parseFilmTracks(
  element: MiniElement,
  id: string,
  timelineId: string,
  tracks: Map<string, PreviewTrack>,
): string[] {
  const trackIds: string[] = []
  for (const child of element.children) {
    if (child.name !== 'film:Track')
      return markupFail('SVML_UNSUPPORTED', `不支持的 Film 子元素：<${child.name}>`)
    trackIds.push(parseFilmTrack(child, id, timelineId, tracks, trackIds))
  }
  if (trackIds.length === 0) failInvalid(`Film ${id} 至少需要一条轨道引用`)
  return trackIds
}

function parseFilm(
  root: MiniElement,
  canvasId: string,
  timelineId: string,
  tracks: Map<string, PreviewTrack>,
  recipes: PreviewRecipes,
): PreviewProject['film'] {
  const element = requireSingleElement(root, 'film:Film', 'Film')
  const id = attrText(element, 'id')
  if (splitPreviewRef(attrRef(element, 'canvas')).base !== canvasId) failInvalid(`Film ${id} canvas 不一致`)
  if (splitPreviewRef(attrRef(element, 'timeline')).base !== timelineId)
    failInvalid(`Film ${id} 引用未知时间线`)
  const look = parseFilmLook(element, id, recipes)
  const trackIds = parseFilmTracks(element, id, timelineId, tracks)
  return { id, appearance: look.appearance, background: look.background, trackIds }
}

function parseVideo(
  root: MiniElement,
  filmId: string,
  timelineId: string,
): { id: string; compositionId: string; timelineId: string } {
  const element = requireSingleElement(root, 'html:Video', 'Video')
  const id = attrText(element, 'id')
  const composition = splitPreviewRef(attrRef(element, 'composition'))
  if (composition.port !== 'composition' || composition.base !== filmId) {
    failInvalid(`Video ${id} composition 必须引用当前 Film`)
  }
  const timeline = splitPreviewRef(attrRef(element, 'timeline'))
  if (timeline.port !== 'timeline' || timeline.base !== timelineId) {
    failInvalid(`Video ${id} timeline 与 Film 不一致`)
  }
  return { id, compositionId: filmId, timelineId }
}

function computeCounts(
  images: Map<string, PreviewImage>,
  motions: Record<string, PreviewPose[]>,
  tracks: PreviewTrack[],
  outputCount: number,
): PreviewCounts {
  const clipCount = tracks.reduce((total, track) => total + track.clips.length, 0)
  return {
    units: tracks.length + 1,
    assets: images.size,
    modules: 2 + images.size + 1 + 1 + 1 + Object.keys(motions).length + tracks.length + clipCount + 2,
    outputCount,
  }
}

function compileProject(source: string, recipeSource: string, sourceFile: string): PreviewProject {
  if (!source.includes('<?svml using="@hypit/markup@1"?>')) failInvalid('SVML 缺少 @hypit/markup@1 头部')
  const root = parseMiniXml(source)
  if (root.name !== 'svml') failInvalid('SVML 根元素必须是 <svml>')
  const recipes = parseRecipesSheet(recipeSource)
  const canvas = parseCanvas(root)
  const clock = parseClock(root)
  const images = parseImages(root)
  const frames = parseFrames(root, canvas.id)
  const extents = parseExtents(root)
  const motions = parseMotions(root)
  const still = parseStill(root, images, clock.id)
  const normalizeId = parseNormalize(root, still.stillId, clock.id)
  const timelineId = parseTimeline(root, normalizeId, clock.id)
  const frameCount = Math.round(still.durationSeconds * clock.frameRate)
  if (frameCount < 1 || frameCount > MAX_FRAME_COUNT) failInvalid(`时间线帧数不合法：${frameCount}`)
  const { tracks } = parseTracks(root, {
    timelineId,
    images,
    frames,
    extents,
    recipes,
    motions,
  })
  const trackMap = new Map(tracks.map((track) => [track.id, track]))
  const film = parseFilm(root, canvas.id, timelineId, trackMap, recipes)
  const video = parseVideo(root, film.id, timelineId)
  return {
    sourceFile,
    canvas,
    clock,
    stillId: still.stillId,
    normalizeId,
    videoId: video.id,
    timeline: { id: timelineId, durationSeconds: still.durationSeconds, frameCount },
    images: [...images.values()],
    frames: Object.fromEntries(frames),
    recipes,
    film,
    tracks,
    motions,
    counts: computeCounts(images, motions, tracks, countReferenceAttrs(root)),
  }
}

export function compilePreview(input: {
  svml: string
  recipes: string
  sourceFile: string
}): PreviewCompileResult {
  try {
    return { ok: true, project: compileProject(input.svml, input.recipes, input.sourceFile) }
  } catch (error) {
    if (error instanceof PreviewMarkupError)
      return { ok: false, diagnostic: { code: error.code, message: error.message } }
    const message = error instanceof Error ? error.message : 'SVML 编译失败'
    return { ok: false, diagnostic: { code: 'SVML_INVALID', message } }
  }
}
