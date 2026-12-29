'use client'

import styles from './frame-studio.module.css'
import type {
  StudioCoreActions,
  StudioDerived,
  StudioFlowActions,
  StudioStateParts,
} from './frame-studio-workspace-controller.ts'
import { errorText } from './frame-studio-workspace-model.ts'
import type { StudioNoticeState } from './frame-studio-workspace-state.ts'
import { AttachmentsPanel } from './FrameStudioAttachmentsPanel.tsx'
import { HistoryPanel } from './FrameStudioHistoryPanel.tsx'
import { JobDetailPanel } from './FrameStudioJobDetailPanel.tsx'
import { PlayerPanel } from './FrameStudioPlayerPanel.tsx'
import { SourcePanel } from './FrameStudioSourcePanel.tsx'
import { SubmitPanel } from './FrameStudioSubmitPanel.tsx'

export type StudioWorkspaceView = {
  readonly parts: StudioStateParts
  readonly derived: StudioDerived
  readonly core: StudioCoreActions
  readonly flow: StudioFlowActions
  readonly base: string
  readonly canWrite: boolean
}

export function StudioNotices({ notice }: { notice: StudioNoticeState }) {
  return (
    <>
      {notice.notice ? (
        <p className={styles.notice} role="status" data-testid="studio-notice">
          {notice.notice}
        </p>
      ) : null}
      {notice.actionError ? (
        <p
          className={styles.errorBanner}
          role="alert"
          data-testid="studio-error"
          data-code={notice.actionError.code ?? ''}
          data-status={notice.actionError.status}
        >
          {errorText(notice.actionError)}
        </p>
      ) : null}
    </>
  )
}

export function StudioSourceSection(view: StudioWorkspaceView) {
  const { parts, derived, core, flow } = view
  return (
    <SourcePanel
      canWrite={view.canWrite}
      assets={parts.source.assets}
      selectedAssetId={parts.source.selectedAssetId}
      onSelectAsset={parts.source.setSelectedAssetId}
      onCheckAsset={flow.handlers.checkAsset}
      sourceKind={parts.source.sourceKind}
      onSourceKind={core.sourceActions.handleSourceKindChange}
      uploadAsNewVersion={parts.source.uploadAsNewVersion}
      onUploadAsNewVersion={parts.source.setUploadAsNewVersion}
      fileInputRef={parts.source.fileInputRef}
      onFileSelected={core.uploadActions.handleFileSelected}
      selectedFile={parts.source.selectedFile}
      onStartUpload={flow.handlers.startUpload}
      pendingUpload={parts.source.pendingUpload}
      onResumeUpload={flow.handlers.resumeUpload}
      uploadFlow={parts.source.uploadFlow}
      busy={derived.busy}
      readiness={parts.source.readiness}
      readinessError={parts.source.readinessError}
      selectedSource={derived.currentSource}
      sourceKindLabel={derived.sourceKindLabel}
    />
  )
}

function StudioPlayerSection({ view }: { view: StudioWorkspaceView }) {
  const { parts, derived, core, flow } = view
  return (
    <PlayerPanel
      canWrite={view.canWrite}
      selectedSource={derived.currentSource}
      base={view.base}
      videoRef={parts.player.videoRef}
      sourceKindLabel={derived.sourceKindLabel}
      readiness={parts.source.readiness}
      probe={derived.probe}
      display={derived.display}
      pointInput={parts.player.pointInput}
      onPointInput={core.locateActions.handlePointInput}
      onLocate={flow.handlers.locate}
      onFrame={core.locateActions.locateFrame}
      busy={derived.busy}
      mapping={parts.player.mapping}
      point={parts.player.point}
      mappingError={parts.player.mappingError}
      proof={parts.player.proof}
      observation={parts.player.observation}
      callbackSupported={parts.player.callbackSupported}
      videoError={parts.player.videoError}
      onAttachCurrent={flow.handlers.attachCurrent}
      attachDisabledReason={derived.attachDisabledReason}
    >
      {view.canWrite && (
        <SubmitPanel
          attachments={parts.attachments.attachmentState.items}
          previewUrls={parts.attachments.attachmentPreviews}
          hasJob={Boolean(parts.jobs.activeJob)}
          submitBusy={parts.jobs.submitBusy}
          submitDisabledReason={derived.submitDisabledReason}
          attachmentValidation={derived.attachmentValidation}
          onSubmit={flow.handlers.submit}
        />
      )}
    </PlayerPanel>
  )
}

function StudioAttachmentSection({ view }: { view: StudioWorkspaceView }) {
  const { parts, derived, core, flow } = view
  const attachments = parts.attachments.attachmentState.items
  return (
    <>
      <AttachmentsPanel
        attachments={attachments}
        previewUrls={parts.attachments.attachmentPreviews}
        staticInputRef={parts.attachments.staticInputRef}
        pasteRef={parts.attachments.pasteRef}
        onStaticFiles={flow.handlers.addStaticFiles}
        onPaste={flow.handlers.paste}
        onRemove={core.attachmentActions.removeAttachmentById}
        disabled={derived.busy || !view.canWrite}
        currentSource={derived.currentSource}
      />
      {parts.attachments.attachmentError ? (
        <p className={styles.errorBanner} role="alert" data-testid="studio-attachment-error">
          {parts.attachments.attachmentError}
        </p>
      ) : null}
    </>
  )
}

export function StudioEditorColumn({ view }: { view: StudioWorkspaceView }) {
  return (
    <div className={styles.mainColumn}>
      <StudioPlayerSection view={view} />
      {view.canWrite && <StudioAttachmentSection view={view} />}
    </div>
  )
}

export function StudioResultColumn({ view }: { view: StudioWorkspaceView }) {
  const { jobs } = view.parts
  return (
    <div className={styles.sideColumn}>
      {(view.canWrite || jobs.activeJob) && (
        <JobDetailPanel
          job={jobs.activeJob}
          events={jobs.events}
          preview={jobs.preview}
          previewBusy={jobs.previewBusy}
          canWrite={view.canWrite}
          lifecycleBusy={jobs.lifecycleBusy}
          onIssuePreview={view.flow.handlers.issuePreview}
          onRefreshPreview={view.flow.handlers.refreshPreview}
          onReloadPreview={view.flow.handlers.reloadPreview}
          onRevokePreview={view.flow.handlers.revokePreview}
          onRenew={view.flow.handlers.renew}
          onCancel={view.flow.handlers.cancel}
          onRetry={view.flow.handlers.retry}
        />
      )}
      <HistoryPanel
        canWrite={view.canWrite}
        jobs={jobs.history}
        activeJobId={jobs.activeJob?.jobId ?? ''}
        busy={jobs.historyBusy || jobs.submitBusy}
        onRefresh={view.flow.handlers.refreshHistory}
        onOpen={view.flow.handlers.openHistory}
      />
    </div>
  )
}
