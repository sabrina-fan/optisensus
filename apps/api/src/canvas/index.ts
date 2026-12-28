export { CanvasError } from './errors.ts'
export type { CanvasErrorCode } from './errors.ts'
export {
  createEmptyCanvasDocument,
  documentForSave,
  exportCanvasDocument,
  parseCanvasDocument,
} from './document.ts'
export { captureDirectorFrame } from './director.ts'
export type { CanvasDirectorCaptureInput } from './director.ts'
export { parseCanvasDirectorProject } from './director-project.ts'
export type { CanvasDirectorProject } from './director-project.ts'
export { createCanvasExportPackage, parseCanvasPackage } from './package.ts'
export { captureVideoFrame, deleteCanvasNodes, deriveAudioTrack, deriveTrimmedMedia } from './operations.ts'
export type { CanvasAudioExtractInput, CanvasFrameCaptureInput, CanvasTrimInput } from './operations.ts'
export { diffCanvasNodeResources } from './resource-references.ts'
export type { CanvasResourceDiff } from './resource-references.ts'
export {
  frameIndexAt,
  lastVideoFrameIndex,
  offsetMilliseconds,
  selectionTimeline,
  trimFrameRange,
} from './timing.ts'
export { CanvasProjectStore } from './projects.ts'
export type {
  CanvasCameraControl,
  CanvasDocument,
  CanvasPanoramaView,
  CanvasEdge,
  CanvasExportPackage,
  CanvasExportPackageInput,
  CanvasJson,
  CanvasJsonObject,
  CanvasMediaSummary,
  CanvasNode,
  CanvasNodePort,
  CanvasProject,
  CanvasProjectStatus,
  CanvasProjectSummary,
  CanvasScope,
  ImportedCanvasArchiveProject,
  ImportedCanvasProject,
} from './types.ts'
