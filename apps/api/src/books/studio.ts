export type {
  StudioApproval,
  StudioAudio,
  StudioCaption,
  StudioDraft,
  StudioExport,
  StudioIdea,
  StudioLayout,
  StudioLock,
  StudioPalette,
  StudioScene,
  StudioState,
} from './studio-types.ts'

export {
  emptyStudioState,
  normalizedText,
  PALETTES,
  randomHexId,
  STUDIO_CATEGORIES,
  STUDIO_FPS,
  STUDIO_HEIGHT,
  STUDIO_WIDTH,
} from './studio-constants.ts'

export type { TimelineLike } from './studio-clock.ts'
export { alignScript } from './studio-align.ts'
export { localIdeas, validateAiIdeas } from './studio-ideas.ts'
export { buildScenes } from './studio-scenes.ts'
export { buildSrt, zipProject } from './studio-output.ts'
