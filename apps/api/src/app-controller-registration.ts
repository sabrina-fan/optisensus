import { CanvasLibraryController } from './canvas-library/controller.js'
import { RolesController } from './access-roles.controller.js'
import { AppController } from './app.controller.js'
import { IdentityController } from './identity.controller.js'
import { AccessController } from './access.controller.js'
import { AdminConsoleController } from './admin-console.controller.js'
import { AssetController } from './asset.controller.js'
import { ExtensionsController } from './extensions/extensions.controller.js'
import { TemplateController } from './template.controller.js'
import { CanvasController } from './canvas-http.controller.js'
import { DepthController } from './depth.controller.js'
import { CanvasAssistantController } from './canvas-assistant-http.controller.js'
import { McpCanvasController } from './mcp-canvas.controller.js'
import { PromptController } from './prompt-http.controller.js'
import { BookController } from './book-http.controller.js'
import { BundleController } from './bundle.controller.js'
import { ImportsController } from './imports.controller.js'
import { DeliveryController } from './delivery.controller.js'
import { DraftController } from './draft.controller.js'
import { EditorController } from './editor-http.controller.js'
import { ManuscriptController } from './manuscript-http.controller.js'
import { EditorDeliveryController } from './editor-delivery.controller.js'
import { LibraryController } from './library-http.controller.js'
import { TaskController } from './task.controller.js'
import { RemakeController } from './remake.controller.js'
import { RemakePlanController } from './remake-plan/controller.ts'
import { HypitRunsController } from './hypit-runs/controller.ts'
import { HypitController } from './hypit-remake/controller.ts'
import { ExecutorController } from './executor.controller.js'
import { RenderSandboxController } from './render-sandbox.controller.js'
import { FrameJobController } from './frame-job.controller.js'
import { FrameStudioController } from './frame-studio.controller.js'
import { GalleryController } from './gallery.controller.js'
import { PersonalAssetsController } from './personal-assets/controller.js'
import { UsageController } from './usage.controller.js'
import { ObservabilityController } from './observability.controller.js'
import { JmController } from './jm.controller.js'
import { JmBudgetController } from './jm-budget.controller.js'
import { JmFinalCompositionController } from './jm-final-composition.controller.js'
import { JM_GENERATION_CONTROLLERS } from './jm-generation-registration.js'
import { JmReferenceController } from './jm-reference.controller.js'
import { JmRoundController } from './jm-round.controller.js'
import { JmSegmentReviewController } from './jm-segment-review.controller.js'
import { WorkflowController } from './workflows/workflow.controller.js'
import { ImageWorkflowController } from './image-workflow.controller.js'
import { GenerationHistoryController } from './generation-history.controller.js'
import { ProjectGenerationController } from './video-order.controller.js'
import { ModelConfigController } from './model-config.controller.js'
import { ModelSelectionController } from './model-selection.controller.js'
import { SpeechGatewayController } from './speech-gateway.controller.js'
import { AnimationController } from './animation-http.controller.js'
import { SoundController } from './sound-http.controller.js'
import { ReferenceController } from './reference.controller.js'
import { EditApprovalController } from './edit-approval.controller.js'
import { EDIT_REVISION_CONTROLLERS } from './edit-revision-registration.js'
import { PROJECT_HISTORY_CONTROLLERS } from './project-history-registration.js'
import { ScriptPairingController } from './script-pairing-http.controller.js'
import { ScriptVideoController } from './script-video/controller.js'
import { PopostController } from './popost/controller.ts'
import { AgentEvaluationController } from './agent-evaluation/controller.js'

export const APP_CONTROLLERS = [
  AppController,
  IdentityController,
  AccessController,
  RolesController,
  AdminConsoleController,
  AssetController,
  ExtensionsController,
  TemplateController,
  CanvasController,
  CanvasLibraryController,
  DepthController,
  CanvasAssistantController,
  McpCanvasController,
  PromptController,
  BookController,
  BundleController,
  ImportsController,
  DeliveryController,
  DraftController,
  EditorController,
  ManuscriptController,
  EditorDeliveryController,
  LibraryController,
  TaskController,
  RemakeController,
  RemakePlanController,
  HypitController,
  HypitRunsController,
  ExecutorController,
  RenderSandboxController,
  FrameJobController,
  FrameStudioController,
  GalleryController,
  PersonalAssetsController,
  UsageController,
  ObservabilityController,
  JmController,
  JmBudgetController,
  JmFinalCompositionController,
  ...JM_GENERATION_CONTROLLERS,
  JmReferenceController,
  JmRoundController,
  JmSegmentReviewController,
  WorkflowController,
  ImageWorkflowController,
  ProjectGenerationController,
  GenerationHistoryController,
  ModelConfigController,
  ModelSelectionController,
  SpeechGatewayController,
  AnimationController,
  SoundController,
  ReferenceController,
  EditApprovalController,
  ...EDIT_REVISION_CONTROLLERS,
  ...PROJECT_HISTORY_CONTROLLERS,
  ScriptPairingController,
  ScriptVideoController,
  PopostController,
  AgentEvaluationController,
]
