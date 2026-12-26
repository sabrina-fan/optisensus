import type { StudioCaption } from './books/studio.ts'
import { EDITOR_MAX_SUBTITLES, EDITOR_MAX_SUBTITLE_LENGTH, type SubtitleInput } from './editor/types.ts'

type StudioSubtitleScale = {
  captions: readonly StudioCaption[]
  sourceFps: number
  targetFps: number
  frameCount: number
}

function frameAt(frame: number, sourceFps: number, targetFps: number, frameCount: number): number {
  const scaled = Math.round((frame * targetFps) / sourceFps)
  return Math.min(frameCount, Math.max(0, scaled))
}

export function studioEditorSubtitles(input: StudioSubtitleScale): SubtitleInput[] {
  const { captions, sourceFps, targetFps, frameCount } = input
  if (!(sourceFps > 0) || !(targetFps > 0) || !(frameCount > 0)) return []
  const subtitles: SubtitleInput[] = []
  let cursor = 0
  for (const caption of captions.slice(0, EDITOR_MAX_SUBTITLES)) {
    const from = Math.max(cursor, frameAt(caption.from, sourceFps, targetFps, frameCount))
    const to = frameAt(caption.to, sourceFps, targetFps, frameCount)
    if (to <= from) continue
    subtitles.push({
      fromFrame: from,
      toFrame: to,
      text: caption.text.slice(0, EDITOR_MAX_SUBTITLE_LENGTH),
    })
    cursor = to
  }
  return subtitles
}
