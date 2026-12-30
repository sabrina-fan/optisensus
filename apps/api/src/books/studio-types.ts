import type { StudioCreationExport } from './creation-types.ts'

export type StudioCategory = 'code' | 'mixed' | 'live' | 'pages'
type StudioStage = 'script' | 'layout' | 'review' | 'done'

export type StudioIdea = {
  id: string
  date: string
  created: string
  generator: string
  salesVerified: boolean
  title: string
  category: StudioCategory
  script: string
  pageRefs: number[]
  referenceIds: string[]
  researchRun?: string
  adaptation: string
  tags: string[]
}

export type StudioAudio = {
  id: string
  versionId: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  duration: number
  created: string
}

export type StudioCaption = {
  from: number
  to: number
  text: string
}

export type StudioLock = {
  scriptHash: string
  audioHash: string
  audio: string
  duration: number
  frames: number
  fps: number
  captions: StudioCaption[]
  match: number
  revision: number
  created: string
}

// 图书只冻结已审核的 CC0 动作音效，不接受剪辑器的其他授权类型或配乐替换。
type BookEffect = Pick<StudioAudio, 'versionId' | 'fileName' | 'contentType' | 'sha256' | 'byteSize'> & {
  actionId: string
  assetId: string
  source: string
  author: string
  license: 'CC0-1.0'
}

export type CreationSound = {
  profile: 'natural' | 'soft' | 'off'
  search: 'disabled' | 'syncing' | 'catalog' | 'unavailable' | 'offline' | 'fixture'
  externalSounds: BookEffect[]
}
export type StudioScene = {
  footageProjectId?: string
  footage?: {
    approvalId: string
    itemId: string
    versionId: string
    sha256: string
    startSeconds: number
    byteSize: number
    category: string
  }
  creationSound?: CreationSound
  id: string
  from: number
  to: number
  title: string
  text: string
  tokens: string[]
  motion: string
  motionCue?: import('./creation-cue-pool.ts').MotionCue
  reason: string
  page: number
  styleSources?: string[]
  media: null
}

export type StudioPalette = {
  option: 0 | 1 | 2
  label: string
  bg: string
  ink: string
  accent: string
  paper: string
}

export type StudioLayout = {
  option: 0 | 1 | 2
  file: string
  frame: number
  label: string
  project: string
  previewVersionId: string
  previewSha256: string
  previewByteSize: number
  palette: Omit<StudioPalette, 'option' | 'label'>
}

export type StudioApproval = {
  option: 0 | 1 | 2
  revision: number
  layoutVersion: string
  created: string
}

type StudioMotionCheck = {
  unique: number
  scenes: number
  palette: number
}

export type StudioExport = {
  visualSources?: Pick<StudioDraft, 'gallery' | 'gallerySummary' | 'styleIds' | 'referenceVideo'>
  id: string
  file: string
  srt: string
  source: string
  project: string
  created: string
  revision: number
  sha256: string
  motionCheck: StudioMotionCheck
  filmVersionId: string
  srtVersionId: string
  zipVersionId: string
  srtSha256: string
  zipSha256: string
  duration: number
  frames: number
  width: number
  height: number
  fps: number
  creation?: StudioCreationExport
}

export type StudioDraft = {
  id: string
  ideaId: string
  title: string
  category: StudioCategory
  script: string
  pageRefs: number[]
  referenceIds: string[]
  researchRun?: string
  adaptation: string
  tags: string[]
  generator: string
  date: string
  created: string
  revision: number
  stage: StudioStage
  audio: StudioAudio | null
  locked: StudioLock | null
  layoutVersion: string | null
  scenes: StudioScene[]
  layouts: StudioLayout[]
  approved: StudioApproval | null
  exports: StudioExport[]
  gallery?: import('./studio-gallery.js').BookGallery | null
  gallerySummary?: import('./studio-gallery.js').GallerySummary
  styleIds: string[]
  referenceVideo: { projectId: string; assetId: string; versionId: string } | null
  referenceProjectId?: string
  layoutInputs?: import('./studio-gallery.js').LayoutInputs | null
  layoutAttempts?: Record<string, number>
  referenceAnalysis?: Record<string, unknown> | null
  styleAnalysis?: Record<string, unknown> | null
  alignmentNotice: string | null
}

export type StudioReference = {
  id: string
  account: string
  caption: string
  query?: string
  url?: string
  likes?: string
  shares?: string
  sales?: string
  observedAt?: string
  category?: StudioCategory
  note?: string
  source?: string
  video?: string | null
  created?: string
  referenceVideo?: NonNullable<StudioDraft['referenceVideo']>
  researchRun?: string
}

export type StudioState = {
  schemaVersion: 1
  references?: StudioReference[]
  ideas: StudioIdea[]
  drafts: StudioDraft[]
  activeDraft: string | null
  updatedAt: string
}
