import { CatalogReferenceController } from './asset-catalog/reference.controller.js'
import { AssetCatalogController } from './asset-catalog/controller.js'
import { VideoOrderWorker } from './video-order-worker.js'
import { VideoOrderApi } from './video-order-api.js'
import { Module } from '@nestjs/common'
import { APP_INTERCEPTOR } from '@nestjs/core'
import { SoundContextService } from './sound-context.service.js'
import { SoundDatabaseService } from './sound-database.service.js'
import { SoundHttpService } from './sound-http.service.js'
import { SoundMediaService } from './sound-media.service.js'
import { SoundPlatformService } from './sound-platform.service.js'
import { SoundRenderService } from './sound-render.service.js'
import { ReferenceContextService } from './reference-context.service.js'
import { ReferenceDatabaseService } from './reference-database.service.js'
import { EditApprovalBindingService } from './edit-approval-binding.service.js'
import { EditApprovalContextService } from './edit-approval-context.service.js'
import { EditApprovalDatabaseService } from './edit-approval-database.service.js'
import { EditApprovalHttpService } from './edit-approval-http.service.js'
import { EditApprovalPauseService } from './edit-approval-pause.service.js'
import { EditApprovalRenderService } from './edit-approval-render.service.js'
import { APP_CONTROLLERS } from './app-controller-registration.js'
import { EDIT_REVISION_PROVIDERS } from './edit-revision-registration.js'
import { PROJECT_HISTORY_PROVIDERS } from './project-history-registration.js'
import { ReferenceHttpService } from './reference-http.service.js'
import { ReferenceModelService } from './reference-model.service.js'
import { ReferencePlatformService } from './reference-platform.service.js'
import { ScriptPairingDatabaseService } from './script-pairing-database.service.js'
import { ScriptPairingPlatformService } from './script-pairing-platform.service.js'
import { ScriptPairingContextService } from './script-pairing-context.service.js'
import { ScriptPairingHttpService } from './script-pairing-http.service.js'
import { ScriptPairingDraftService } from './script-pairing-draft.service.js'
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
import { AdminConsoleService } from './admin-console.service.js'
import { AssetDatabaseService } from './asset-database.service.js'
import type { HypitLedger } from './canvas-assistant/hypit-ledger.js'
import { AssetService } from './asset.service.js'
import { BookAssetGateway } from './book-asset-gateway.js'
import { BookCreationBillingService } from './book-creation-billing.service.js'
import { BookDatabaseService } from './book-database.service.js'
import { BookService } from './book-http.service.js'
import { BookStudioPlatformService } from './book-studio-platform.service.js'
import { BookStudioRenderer } from './book-studio-renderer.js'
import { BookStudioService } from './book-studio.service.js'
import { BookStudioViewService } from './book-studio-view.service.js'
import { CanvasDatabaseService } from './canvas-database.service.js'
import { CanvasAssistantDatabaseService } from './canvas-assistant-database.service.js'
import { CanvasAssistantService } from './canvas-assistant-http.service.js'
import { CanvasNodeService } from './canvas-node.service.ts'
import { CanvasService } from './canvas-http.service.js'
import { McpCanvasService } from './mcp-canvas.service.js'
import { PromptDatabaseService } from './prompt-database.service.js'
import { PromptService } from './prompt-http.service.js'
import { RemakeDatabaseService } from './remake-database.service.js'
import { RemakeService } from './remake.service.js'
import { HypitRunStore } from './asset-store-hypit-runs.ts'
import { HypitPublisher } from './hypit-runs/publisher.ts'
import { HypitWorker } from './hypit-runs/worker.ts'
import { HypitSources } from './hypit-runs/snapshot.ts'
import { RemakePlanAnalysisService } from './remake-plan/analysis.service.ts'
import { RemakePlanContextService } from './remake-plan/context.service.ts'
import { RemakePlanDatabaseService } from './remake-plan/database.service.ts'
import { RemakePlanHttpService } from './remake-plan/http.service.ts'
import { RemakePlanPlatformService } from './remake-plan/platform.service.ts'
import { RemakePlanService } from './remake-plan/plans.service.ts'
import { RemakePlanRenderer } from './remake-plan/renderer.service.ts'
import { RemakePlanRunsService } from './remake-plan/runs.service.ts'
import { DepthDatabaseService } from './depth-database.service.js'
import { DepthService } from './depth.service.js'
import { DraftService } from './draft.service.js'
import { DeliveryDatabaseService } from './delivery-database.service.js'
import { DeliveryService } from './delivery.service.js'
import { ExecutorDatabaseService } from './executor-database.service.js'
import { ExecutorService } from './executor.service.js'
import { EditorDeliveryDatabaseService } from './editor-delivery-database.service.js'
import { EditorDeliveryPlatformService } from './editor-delivery-platform.service.js'
import { EditorExportService } from './editor-export.service.js'
import { EditorHandoffService } from './editor-handoff.service.js'
import { EditorDatabaseService } from './editor-database.service.js'
import { EditorPauseTrimPlatformService } from './editor-pause-platform.service.js'
import { EditorPauseTrimService } from './editor-pause-trim.service.js'
import { EditorService } from './editor-http.service.js'
import { ManuscriptDatabaseService } from './manuscript-database.service.js'
import { ManuscriptService } from './manuscript-http.service.js'
import { FrameJobService } from './frame-job.service.js'
import { FrameStudioService } from './frame-studio.service.js'
import { GalleryDatabaseService } from './gallery-database.service.js'
import { GalleryService } from './gallery.service.js'
import { GalleryTemplateService } from './gallery-template.service.js'
import { ExtensionsService } from './extensions/extensions.service.js'
import { IdentityService } from './identity.service.js'
import { ImageWorkflowDatabaseService } from './image-workflow-database.service.js'
import { ImageWorkflowService } from './image-workflow.service.js'
import { ImportsDatabaseService } from './imports-database.service.js'
import { BundleService } from './bundle.service.js'
import { CyCc0CatalogService } from './cy-cc0/service.js'
import { ImportsService } from './imports.service.js'
import { JmDatabaseService } from './jm-database.service.js'
import { JmAccess } from './jm-access.js'
import { JmBudgetService } from './jm-budget.service.js'
import { JmNarrationService } from './jm-narration.service.js'
import { JmPromptService } from './jm-prompt.service.js'
import { JmReferenceService } from './jm-reference.service.js'
import { JmRoundService } from './jm-round.service.js'
import { JmFinalCompositionService } from './jm-final-composition.service.js'
import { JM_GENERATION_PROVIDERS } from './jm-generation-registration.js'
import { JmRuntimeServices } from './jm-runtime-services.js'
import { JmSegmentReviewService } from './jm-segment-review.service.js'
import { JmTourService } from './jm-tour.service.js'
import { JmTranscriptionService } from './jm-transcription.service.js'
import { JmService } from './jm.service.js'
import { LibraryAssetGateway } from './library-asset-gateway.js'
import { LibraryDatabaseService } from './library-database.service.js'
import { LibraryService } from './library-http.service.js'
import { ModelConfigService } from './model-config.service.js'
import { BudgetedCallService } from './budgeted-call.service.js'
import { PlatformGatewayService } from './platform-gateway.service.js'
import { ModelGatewayService } from './model-gateway.service.js'
import { ModelSelectionService } from './model-selection.service.js'
import { SpeechGatewayService } from './speech-gateway.service.js'
import { ObservabilityDatabaseService } from './observability-database.service.js'
import { ObservabilityInterceptor } from './observability.interceptor.js'
import { ObservabilityRecorder } from './observability-recorder.js'
import { ObservabilityService } from './observability.service.js'
import { AgentEvaluationDatabaseService } from './agent-evaluation/database.service.js'
import { AgentEvaluationService } from './agent-evaluation/http.service.js'
import { RenderSandboxService } from './render-sandbox.service.js'
import { PersonalAssetsService } from './personal-assets/service.js'
import { PersonalAssetsDatabaseService } from './personal-assets-database.service.js'
import { TemplateDatabaseService } from './template-database.service.js'
import { TemplateService } from './template.service.js'
import { TaskDatabaseService } from './task-database.service.js'
import { TaskService } from './task.service.js'
import { UsageService } from './usage.service.js'
import { WorkbenchAccessService } from './workbench-access.service.js'
import { WorkflowDatabaseService } from './workflow-database.service.js'
import { WorkflowAdvancer } from './workflows/workflow-advance.js'
import { WorkflowService } from './workflows/workflow.service.js'
import { WorkflowTaskRunner } from './workflows/workflow-task-runner.js'

@Module({
  controllers: [...APP_CONTROLLERS, AssetCatalogController, CatalogReferenceController],
  providers: [
    IdentityService,
    AccessDatabaseService,
    AccessService,
    AdminConsoleService,
    WorkbenchAccessService,
    AssetDatabaseService,
    {
      provide: 'IC_HYPIT_MEDIA_LEDGER',
      inject: [AssetDatabaseService],
      useFactory: (db: AssetDatabaseService): HypitLedger => ({
        claim: async (order) => (await db.store()).hypitMedia.claim(order),
        save: async (lease, progress, state) => (await db.store()).hypitMedia.save(lease, progress, state),
        read: async (key) => (await db.store()).hypitMedia.read(key),
      }),
    },
    AssetService,
    ExtensionsService,
    TemplateDatabaseService,
    TemplateService,
    CanvasDatabaseService,
    CanvasAssistantDatabaseService,
    CanvasAssistantService,
    CanvasNodeService,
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
    BundleService,
    CyCc0CatalogService,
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
    HypitRunStore,
    HypitSources,
    HypitPublisher,
    HypitWorker,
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
    JmReferenceService,
    JmRoundService,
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
    BudgetedCallService,
    PlatformGatewayService,
    ModelGatewayService,
    VideoOrderApi,
    VideoOrderWorker,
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
