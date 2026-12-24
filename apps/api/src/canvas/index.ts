export { CanvasError } from './errors.ts'
export type { CanvasErrorCode } from './errors.ts'
export { createEmptyCanvasDocument, exportCanvasDocument, parseCanvasDocument } from './document.ts'
export { createCanvasExportPackage, parseCanvasPackage } from './package.ts'
export { captureVideoFrame, deleteCanvasNodes, deriveAudioTrack, deriveTrimmedMedia } from './operations.ts'
export type {
  CanvasAudioExtractInput,
  CanvasDeriveBaseInput,
  CanvasDeriveResult,
  CanvasFrameCaptureInput,
  CanvasNodeDeleteResult,
  CanvasTrimInput,
} from './operations.ts'
export {
  frameIndexAt,
  lastVideoFrameIndex,
  offsetMilliseconds,
  selectionTimeline,
  trimFrameRange,
} from './timing.ts'
export type {
  CanvasFrameRange,
  CanvasSelectionTimeline,
  CanvasSelectionTimelineInput,
  CanvasSubtitleCue,
  CanvasTimelineSubtitle,
} from './timing.ts'
export { CanvasProjectStore } from './projects.ts'
export type {
  CanvasBackgroundMode,
  CanvasDocument,
  CanvasEdge,
  CanvasExportPackage,
  CanvasExportPackageInput,
  CanvasExportPackageItem,
  CanvasExportPackageProject,
  CanvasJson,
  CanvasJsonObject,
  CanvasMediaSummary,
  CanvasNode,
  CanvasNodePort,
  CanvasNodeType,
  CanvasPanelState,
  CanvasPackageConnection,
  CanvasPortDirection,
  CanvasPortMediaType,
  CanvasProject,
  CanvasProjectStatus,
  CanvasProjectStoreOptions,
  CanvasProjectSummary,
  CanvasScope,
  CanvasViewport,
  CanvasWorkbench,
  CopyCanvasProjectInput,
  CreateCanvasProjectInput,
  DeleteCanvasProjectInput,
  ExportCanvasPackageInput,
  ImportedCanvasProject,
  ImportCanvasPackageInput,
  ListCanvasProjectsInput,
  OpenCanvasProjectInput,
  ParseCanvasPackageOptions,
  RenameCanvasProjectInput,
  SaveCanvasDocumentInput,
} from './types.ts'
