import { Module } from '@nestjs/common'
import { APP_INTERCEPTOR } from '@nestjs/core'
import { AccessController } from './access.controller.js'
import { AnimationController } from './animation-http.controller.js'
import { SoundController } from './sound-http.controller.js'
import { SoundContextService } from './sound-context.service.js'
import { SoundDatabaseService } from './sound-database.service.js'
import { SoundHttpService } from './sound-http.service.js'
import { SoundMediaService } from './sound-media.service.js'
import { SoundPlatformService } from './sound-platform.service.js'
import { SoundRenderService } from './sound-render.service.js'
import { ReferenceController } from './reference.controller.js'
import { ReferenceContextService } from './reference-context.service.js'
import { ReferenceDatabaseService } from './reference-database.service.js'
import { EditApprovalController } from './edit-approval.controller.js'
import { EditApprovalBindingService } from './edit-approval-binding.service.js'
import { EditApprovalContextService } from './edit-approval-context.service.js'
import { EditApprovalDatabaseService } from './edit-approval-database.service.js'
import { EditApprovalHttpService } from './edit-approval-http.service.js'
import { EditApprovalPauseService } from './edit-approval-pause.service.js'
import { EditApprovalRenderService } from './edit-approval-render.service.js'
import { EDIT_REVISION_CONTROLLERS, EDIT_REVISION_PROVIDERS } from './edit-revision-registration.js'
import { PROJECT_HISTORY_CONTROLLERS, PROJECT_HISTORY_PROVIDERS } from './project-history-registration.js'
import { ReferenceHttpService } from './reference-http.service.js'
import { ReferenceModelService } from './reference-model.service.js'
import { ReferencePlatformService } from './reference-platform.service.js'
import { ScriptPairingController } from './script-pairing-http.controller.js'
import { ScriptPairingDatabaseService } from './script-pairing-database.service.js'
import { ScriptPairingPlatformService } from './script-pairing-platform.service.js'
import { ScriptPairingContextService } from './script-pairing-context.service.js'
import { ScriptPairingHttpService } from './script-pairing-http.service.js'
import { ScriptPairingDraftService } from './script-pairing-draft.service.js'
import { ScriptVideoController } from './script-video/controller.js'
import { ScriptVideoArchivesService } from './script-video/archives.service.js'
import { ScriptVideoContextService } from './script-video/context.service.js'
import { ScriptVideoCopiesService } from './script-video/copies.service.js'
import { ScriptVideoDatabaseService } from './script-video/database.service.js'
import { ScriptVideoHttpService } from './script-video/http.service.js'
import { ScriptVideoModelService } from './script-video/model.service.js'
import { ScriptVideoPlatformService } from './script-video/platform.service.js'
import { ScriptVideoRenderer } from './script-video/renderer.service.js'
import { ScriptVideoRendersService } from './script-video/renders.service.js'
import { ScriptVideoTasksService } from './script-video/tasks.service.js'
import { PopostController } from './popost/controller.ts'
import { PopostContextService } from './popost/context.service.ts'
import { PopostDatabaseService } from './popost/database.service.ts'
import { PopostHttpService } from './popost/http.service.ts'
import { PopostPlatformService } from './popost/platform.service.ts'
import { PopostProjectsService } from './popost/projects.service.ts'
import { PopostRenderer } from './popost/renderer.service.ts'
import { PopostRendersService } from './popost/renders.service.ts'
import { PopostSpeechService } from './popost/speech.service.ts'
import { AnimationContextService } from './animation-context.service.js'
import { AnimationDatabaseService } from './animation-database.service.js'
import { AnimationHttpService } from './animation-http.service.js'
import { AnimationPlatformService } from './animation-platform.service.js'
import { AnimationRenderService } from './animation-render.service.js'
import { SandboxAnimationRenderer } from './animation-renderer.service.js'
import { AccessDatabaseService } from './access-database.service.js'
import { AccessService } from './access-service.js'
import { AdminConsoleController } from './admin-console.controller.js'
import { AdminConsoleService } from './admin-console.service.js'
import { AssetController } from './asset.controller.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { AssetService } from './asset.service.js'
import { AppController } from './app.controller.js'
import { BookAssetGateway } from './book-asset-gateway.js'
import { BookCreationBillingService } from './book-creation-billing.service.js'
import { BookDatabaseService } from './book-database.service.js'
import { BookController } from './book-http.controller.js'
import { BookService } from './book-http.service.js'
import { BookStudioPlatformService } from './book-studio-platform.service.js'
import { BookStudioRenderer } from './book-studio-renderer.js'
import { BookStudioService } from './book-studio.service.js'
import { BookStudioViewService } from './book-studio-view.service.js'
import { CanvasController } from './canvas-http.controller.js'
import { CanvasDatabaseService } from './canvas-database.service.js'
import { CanvasAssistantController } from './canvas-assistant-http.controller.js'
import { CanvasAssistantDatabaseService } from './canvas-assistant-database.service.js'
import { CanvasAssistantService } from './canvas-assistant-http.service.js'
import { CanvasService } from './canvas-http.service.js'
import { McpCanvasController } from './mcp-canvas.controller.js'
import { McpCanvasService } from './mcp-canvas.service.js'
import { PromptController } from './prompt-http.controller.js'
import { PromptDatabaseService } from './prompt-database.service.js'
import { PromptService } from './prompt-http.service.js'
import { RemakeController } from './remake.controller.js'
import { RemakeDatabaseService } from './remake-database.service.js'
import { RemakeService } from './remake.service.js'
import { RemakePlanAnalysisService } from './remake-plan/analysis.service.ts'
import { RemakePlanContextService } from './remake-plan/context.service.ts'
import { RemakePlanController } from './remake-plan/controller.ts'
import { RemakePlanDatabaseService } from './remake-plan/database.service.ts'
import { RemakePlanHttpService } from './remake-plan/http.service.ts'
import { RemakePlanPlatformService } from './remake-plan/platform.service.ts'
import { RemakePlanService } from './remake-plan/plans.service.ts'
import { RemakePlanRenderer } from './remake-plan/renderer.service.ts'
import { RemakePlanRunsService } from './remake-plan/runs.service.ts'
import { DeliveryController } from './delivery.controller.js'
import { DepthController } from './depth.controller.js'
import { DepthDatabaseService } from './depth-database.service.js'
import { DepthService } from './depth.service.js'
import { DraftController } from './draft.controller.js'
import { DraftService } from './draft.service.js'
import { DeliveryDatabaseService } from './delivery-database.service.js'
import { DeliveryService } from './delivery.service.js'
import { ExecutorController } from './executor.controller.js'
import { ExecutorDatabaseService } from './executor-database.service.js'
import { ExecutorService } from './executor.service.js'
import { EditorDeliveryController } from './editor-delivery.controller.js'
import { EditorDeliveryDatabaseService } from './editor-delivery-database.service.js'
import { EditorDeliveryPlatformService } from './editor-delivery-platform.service.js'
import { EditorExportService } from './editor-export.service.js'
import { EditorHandoffService } from './editor-handoff.service.js'
import { EditorController } from './editor-http.controller.js'
import { EditorDatabaseService } from './editor-database.service.js'
import { EditorPauseTrimPlatformService } from './editor-pause-platform.service.js'
import { EditorPauseTrimService } from './editor-pause-trim.service.js'
import { EditorService } from './editor-http.service.js'
import { ManuscriptController } from './manuscript-http.controller.js'
import { ManuscriptDatabaseService } from './manuscript-database.service.js'
import { ManuscriptService } from './manuscript-http.service.js'
import { ExtensionsController } from './extensions/extensions.controller.js'
import { FrameJobController } from './frame-job.controller.js'
import { FrameJobService } from './frame-job.service.js'
import { FrameStudioController } from './frame-studio.controller.js'
import { FrameStudioService } from './frame-studio.service.js'
import { GalleryController } from './gallery.controller.js'
import { GalleryDatabaseService } from './gallery-database.service.js'
import { GalleryService } from './gallery.service.js'
import { GalleryTemplateService } from './gallery-template.service.js'
import { ExtensionsService } from './extensions/extensions.service.js'
import { IdentityController } from './identity.controller.js'
import { IdentityService } from './identity.service.js'
import { ImageWorkflowController } from './image-workflow.controller.js'
import { ImageWorkflowDatabaseService } from './image-workflow-database.service.js'
import { ImageWorkflowService } from './image-workflow.service.js'
import { ImportsController } from './imports.controller.js'
import { ImportsDatabaseService } from './imports-database.service.js'
import { ImportsService } from './imports.service.js'
import { InvitationService } from './invitation.service.js'
import { JmBudgetController } from './jm-budget.controller.js'
import { JmController } from './jm.controller.js'
import { JmDatabaseService } from './jm-database.service.js'
import { JmAccess } from './jm-access.js'
import { JmBudgetService } from './jm-budget.service.js'
import { JmFinalCompositionController } from './jm-final-composition.controller.js'
import { JmNarrationService } from './jm-narration.service.js'
import { JmPromptService } from './jm-prompt.service.js'
import { JmSegmentReviewController } from './jm-segment-review.controller.js'
import { JmFinalCompositionService } from './jm-final-composition.service.js'
import { JM_GENERATION_CONTROLLERS, JM_GENERATION_PROVIDERS } from './jm-generation-registration.js'
import { JmRuntimeServices } from './jm-runtime-services.js'
import { JmSegmentReviewService } from './jm-segment-review.service.js'
import { JmTourService } from './jm-tour.service.js'
import { JmTranscriptionService } from './jm-transcription.service.js'
import { JmService } from './jm.service.js'
import { LibraryAssetGateway } from './library-asset-gateway.js'
import { LibraryDatabaseService } from './library-database.service.js'
import { LibraryController } from './library-http.controller.js'
import { LibraryService } from './library-http.service.js'
import { ModelConfigController } from './model-config.controller.js'
import { ModelConfigService } from './model-config.service.js'
import { ModelGatewayController } from './model-gateway.controller.js'
import { ModelGatewayService } from './model-gateway.service.js'
import { ModelSelectionController } from './model-selection.controller.js'
import { ModelSelectionService } from './model-selection.service.js'
import { SpeechGatewayController } from './speech-gateway.controller.js'
import { SpeechGatewayService } from './speech-gateway.service.js'
import { ObservabilityController } from './observability.controller.js'
import { ObservabilityDatabaseService } from './observability-database.service.js'
import { ObservabilityInterceptor } from './observability.interceptor.js'
import { ObservabilityRecorder } from './observability-recorder.js'
import { ObservabilityService } from './observability.service.js'
import { AgentEvaluationController } from './agent-evaluation/controller.js'
import { AgentEvaluationDatabaseService } from './agent-evaluation/database.service.js'
import { AgentEvaluationService } from './agent-evaluation/http.service.js'
import { RenderSandboxController } from './render-sandbox.controller.js'
import { RenderSandboxService } from './render-sandbox.service.js'
import { PersonalAssetsController } from './personal-assets/controller.js'
import { PersonalAssetsService } from './personal-assets/service.js'
import { PersonalAssetsDatabaseService } from './personal-assets-database.service.js'
import { TemplateController } from './template.controller.js'
import { TemplateDatabaseService } from './template-database.service.js'
import { TemplateService } from './template.service.js'
import { TaskController } from './task.controller.js'
import { TaskDatabaseService } from './task-database.service.js'
import { TaskService } from './task.service.js'
import { UsageController } from './usage.controller.js'
import { UsageService } from './usage.service.js'
import { WorkbenchAccessService } from './workbench-access.service.js'
import { WorkflowDatabaseService } from './workflow-database.service.js'
import { WorkflowAdvancer } from './workflows/workflow-advance.js'
import { WorkflowController } from './workflows/workflow.controller.js'
import { WorkflowService } from './workflows/workflow.service.js'
import { WorkflowTaskRunner } from './workflows/workflow-task-runner.js'

@Module({
  controllers: [
    AppController,
    IdentityController,
    AccessController,
    AdminConsoleController,
    AssetController,
    ExtensionsController,
    TemplateController,
    CanvasController,
    DepthController,
    CanvasAssistantController,
    McpCanvasController,
    PromptController,
    BookController,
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
    JmSegmentReviewController,
    ...JM_GENERATION_CONTROLLERS,
    WorkflowController,
    ImageWorkflowController,
    ModelGatewayController,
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
  ],
  providers: [
    IdentityService,
    AccessDatabaseService,
    AccessService,
    AdminConsoleService,
    InvitationService,
    WorkbenchAccessService,
    AssetDatabaseService,
    AssetService,
    ExtensionsService,
    TemplateDatabaseService,
    TemplateService,
    CanvasDatabaseService,
    CanvasAssistantDatabaseService,
    CanvasAssistantService,
    CanvasService,
    DepthDatabaseService,
    DepthService,
    McpCanvasService,
    PromptDatabaseService,
    PromptService,
    BookDatabaseService,
    BookCreationBillingService,
    BookAssetGateway,
    BookService,
    BookStudioPlatformService,
    BookStudioRenderer,
    BookStudioViewService,
    BookStudioService,
    ImportsDatabaseService,
    ImportsService,
    DeliveryDatabaseService,
    DeliveryService,
    DraftService,
    EditorDatabaseService,
    EditorService,
    EditorPauseTrimPlatformService,
    EditorPauseTrimService,
    ManuscriptDatabaseService,
    ManuscriptService,
    EditorDeliveryDatabaseService,
    EditorDeliveryPlatformService,
    EditorHandoffService,
    EditorExportService,
    LibraryDatabaseService,
    LibraryAssetGateway,
    LibraryService,
    TaskDatabaseService,
    TaskService,
    RemakeDatabaseService,
    RemakeService,
    RemakePlanDatabaseService,
    RemakePlanContextService,
    RemakePlanPlatformService,
    RemakePlanAnalysisService,
    RemakePlanRenderer,
    RemakePlanRunsService,
    RemakePlanService,
    RemakePlanHttpService,
    ExecutorDatabaseService,
    ExecutorService,
    RenderSandboxService,
    FrameJobService,
    FrameStudioService,
    GalleryDatabaseService,
    GalleryService,
    GalleryTemplateService,
    PersonalAssetsDatabaseService,
    PersonalAssetsService,
    UsageService,
    ObservabilityDatabaseService,
    ObservabilityRecorder,
    AgentEvaluationDatabaseService,
    AgentEvaluationService,
    ObservabilityService,
    JmDatabaseService,
    JmAccess,
    JmService,
    JmBudgetService,
    JmNarrationService,
    JmPromptService,
    JmTranscriptionService,
    JmSegmentReviewService,
    ...JM_GENERATION_PROVIDERS,
    JmTourService,
    JmFinalCompositionService,
    JmRuntimeServices,
    WorkflowDatabaseService,
    WorkflowTaskRunner,
    WorkflowAdvancer,
    WorkflowService,
    ImageWorkflowDatabaseService,
    ImageWorkflowService,
    ModelGatewayService,
    ModelConfigService,
    ModelSelectionService,
    SpeechGatewayService,
    AnimationDatabaseService,
    EditApprovalDatabaseService,
    EditApprovalContextService,
    EditApprovalBindingService,
    EditApprovalRenderService,
    EditApprovalPauseService,
    EditApprovalHttpService,
    ...EDIT_REVISION_PROVIDERS,
    ...PROJECT_HISTORY_PROVIDERS,
    AnimationContextService,
    AnimationPlatformService,
    SandboxAnimationRenderer,
    AnimationRenderService,
    AnimationHttpService,
    SoundDatabaseService,
    SoundContextService,
    SoundPlatformService,
    SoundMediaService,
    SoundRenderService,
    SoundHttpService,
    ReferenceDatabaseService,
    ReferenceContextService,
    ReferencePlatformService,
    ReferenceModelService,
    ReferenceHttpService,
    ScriptPairingDatabaseService,
    ScriptPairingPlatformService,
    ScriptPairingContextService,
    ScriptPairingHttpService,
    ScriptPairingDraftService,
    ScriptVideoDatabaseService,
    ScriptVideoContextService,
    ScriptVideoModelService,
    ScriptVideoTasksService,
    ScriptVideoPlatformService,
    ScriptVideoRenderer,
    ScriptVideoRendersService,
    ScriptVideoArchivesService,
    ScriptVideoCopiesService,
    ScriptVideoHttpService,
    PopostDatabaseService,
    PopostContextService,
    PopostPlatformService,
    PopostSpeechService,
    PopostRenderer,
    PopostRendersService,
    PopostProjectsService,
    PopostHttpService,
    { provide: APP_INTERCEPTOR, useClass: ObservabilityInterceptor },
  ],
})
export class AppModule {}
