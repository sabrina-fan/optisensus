import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import type {
  VideoAsset,
  VideoFormDraft,
  VideoModelPolicy,
  VideoNotice,
  VideoReferenceRole,
  VideoRegistration,
  VideoTaskRecord,
} from '../../../../../../lib/video-generation-types.ts'

export const VIDEO_POLL_INTERVAL_MS = 5000

export type VideoPreview = {
  taskId: string
  index: number
  assetId: string
  versionId: string
  fileName: string
  url: string
}

export type ProjectReference = { assetId: string; role: VideoReferenceRole }

export type VideoWorkspaceController = {
  applyReceipt: (
    key: string,
    result: import('../../../../../../lib/video-generation-types.ts').VideoGenerationResult,
  ) => void
  loading: boolean
  loadError: string | null
  notice: VideoNotice | null
  models: ModelCapability[]
  policies: VideoModelPolicy[]
  selectedPolicy: VideoModelPolicy | undefined
  assets: VideoAsset[]
  draft: VideoFormDraft | null
  wire: { ready: boolean; error: string | undefined; preview: string }
  formErrors: string[]
  tasks: VideoTaskRecord[]
  busyKey: string | null
  preview: VideoPreview | null
  reload: () => Promise<void>
  selectModel: (profileKey: string) => void
  setCamera: (camera: NonNullable<VideoFormDraft['camera']>) => void
  setParameter: (name: string, value: string | boolean) => void
  setAspectRatio: (value: string) => void
  setCount: (value: number) => void
  addReference: (choice?: ProjectReference) => void
  setReferenceRole: (id: string, role: VideoReferenceRole) => void
  setReferenceAsset: (id: string, assetId: string) => void
  removeReference: (id: string) => void
  submit: () => Promise<void>
  recoverTask: (task: VideoTaskRecord) => Promise<void>
  retryTask: (task: VideoTaskRecord) => Promise<void>
  collectTask: (task: VideoTaskRecord, manual?: boolean) => Promise<void>
  playResult: (task: VideoTaskRecord, registration: VideoRegistration) => Promise<void>
  downloadResult: (registration: VideoRegistration) => Promise<void>
  closePreview: () => void
}
