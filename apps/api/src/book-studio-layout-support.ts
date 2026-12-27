import { sha256Hex } from './book-http-support.js'
import type { BookStudioCaller, BookStudioPlatformService } from './book-studio-platform.service.js'
import type { LayoutPreviewOutput } from './book-studio-renderer.js'
import {
  PALETTES,
  STUDIO_FPS,
  type StudioDraft,
  type StudioLayout,
  type StudioScene,
} from './books/studio.js'

export function layoutPreviewFrame(scenes: readonly StudioScene[]): number {
  const previewScene = scenes[Math.min(1, scenes.length - 1)]!
  const sample = previewScene.motionCue
    ? previewScene
    : (scenes.find((scene) => scene.motionCue) ?? previewScene)
  return Math.min(sample.to - 1, sample.from + (sample.motionCue ? 6 : STUDIO_FPS))
}

export async function uploadLayoutPreviews(
  platform: BookStudioPlatformService,
  caller: BookStudioCaller,
  input: {
    bookId: string
    draft: StudioDraft
    previews: LayoutPreviewOutput[]
    layoutVersion: string
    nodes: StudioScene[]
    colors?: StudioLayout['palette']
    frame: number
  },
): Promise<StudioLayout[]> {
  const layouts: StudioLayout[] = []
  for (const preview of input.previews) {
    const palette = { ...PALETTES[preview.option]!, ...input.colors }
    const node = input.nodes[preview.option]
    const file = `${input.draft.id}-layout-${preview.option + 1}.jpg`
    const version = await platform.upload(caller, {
      bytes: preview.bytes,
      fileName: file,
      contentType: 'image/jpeg',
      retentionClass: 'result',
    })
    await platform.acquireHold(
      caller,
      version.versionId,
      `book-layout:${input.bookId}:${input.layoutVersion}:${preview.option}`,
    )
    layouts.push({
      option: preview.option,
      file,
      frame: node ? layoutPreviewFrame([node]) : input.frame,
      label: node ? `文案节点 ${preview.option + 1} · ${node.title}` : palette.label,
      project: node ? input.layoutVersion : `${input.draft.id}-layout-${preview.option + 1}`,
      previewVersionId: version.versionId,
      previewSha256: sha256Hex(preview.bytes),
      previewByteSize: preview.bytes.length,
      palette: {
        bg: palette.bg,
        ink: palette.ink,
        accent: palette.accent,
        paper: palette.paper,
      },
    })
  }
  return layouts
}

export function layoutUpdatedDraft(
  draft: StudioDraft,
  input: { scenes: StudioScene[]; layouts: StudioLayout[]; layoutVersion: string },
): StudioDraft {
  return {
    ...draft,
    layoutVersion: input.layoutVersion,
    scenes: input.scenes,
    layouts: input.layouts,
    stage: 'review',
    approved: null,
  }
}
