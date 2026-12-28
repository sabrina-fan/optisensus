'use client'

import { StudioTool } from './StudioTool.tsx'
import type { NarrationForm } from '../../../../../../lib/narration-form.ts'
import type { JmShootingMode, JmTask, JmTaskPrompts } from '../../../../../../lib/narration-types.ts'
import { FinalCompositionPanel } from './FinalCompositionPanel.tsx'
import { NarrationGenerationPanel } from './NarrationGenerationPanel.tsx'
import { NarrationPromptsPanel } from './NarrationPromptsPanel.tsx'
import { SegmentReviewPanel } from './SegmentReviewPanel.tsx'
import { TranscriptionPanel } from './TranscriptionPanel.tsx'

type NarrationAuxiliaryPanelsProps = {
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  form: NarrationForm
  canWrite: boolean
  busy: boolean
  onFieldChange: (field: keyof NarrationForm, value: string) => void
  onTranscriptionSucceeded: () => Promise<void> | void
  onSegmentTaskChanged: () => Promise<void> | void
  onGenerationTaskChanged: (background?: boolean) => Promise<void> | void
}

export function NarrationAuxiliaryPanels(props: NarrationAuxiliaryPanelsProps) {
  return (
    <>
      <StudioTool tool="transcribe">
        <TranscriptionPanel
          workspaceId={props.workspaceId}
          projectId={props.projectId}
          currentTask={props.currentTask}
          script={props.form.script}
          canWrite={props.canWrite}
          busy={props.busy}
          onScriptChange={(value) => props.onFieldChange('script', value)}
          onSucceeded={() => {
            void props.onTranscriptionSucceeded()
          }}
        />
      </StudioTool>
      <StudioTool tool="review">
        <SegmentReviewPanel
          workspaceId={props.workspaceId}
          projectId={props.projectId}
          currentTask={props.currentTask}
          canWrite={props.canWrite}
          busy={props.busy}
          onChanged={props.onSegmentTaskChanged}
        />
      </StudioTool>
      <StudioTool tool="generation">
        <NarrationGenerationPanel
          workspaceId={props.workspaceId}
          projectId={props.projectId}
          currentTask={props.currentTask}
          canWrite={props.canWrite}
          busy={props.busy}
          onChanged={props.onGenerationTaskChanged}
        />
      </StudioTool>
      <StudioTool tool="output">
        <FinalCompositionPanel
          workspaceId={props.workspaceId}
          projectId={props.projectId}
          currentTask={props.currentTask}
          canWrite={props.canWrite}
          busy={props.busy}
          onChanged={() => {
            void props.onSegmentTaskChanged()
          }}
        />
      </StudioTool>
    </>
  )
}

type NarrationPromptsSectionProps = {
  styleLocked: boolean
  currentTask: JmTask | null
  promptLoadError: string | null
  refreshPrompts: () => void
  prompts: JmTaskPrompts | null
  shootingMode: JmShootingMode
  wardrobe: string
  promptDrafts: Record<number, string>
  tailFramePreviewUrl: string | null
  disabled: boolean
  onShootingModeChange: (mode: JmShootingMode) => void
  onWardrobeChange: (value: string) => void
  onPromptDraftChange: (index: number, value: string) => void
  onResetSegmentPrompt: (index: number) => void
  onSavePrompts: () => void
  onUploadFirstSegment: (file: File) => void
  onExtractTailFrame: () => void
}

export function NarrationPromptsSection(props: NarrationPromptsSectionProps) {
  return (
    <NarrationPromptsPanel
      currentTask={props.currentTask}
      promptLoadError={props.promptLoadError}
      refreshPrompts={props.refreshPrompts}
      prompts={props.prompts}
      shootingMode={props.shootingMode}
      wardrobe={props.wardrobe}
      promptDrafts={props.promptDrafts}
      previewUrl={props.tailFramePreviewUrl}
      styleLocked={props.styleLocked}
      disabled={props.disabled}
      onShootingModeChange={props.onShootingModeChange}
      onWardrobeChange={props.onWardrobeChange}
      onPromptDraftChange={props.onPromptDraftChange}
      onResetSegmentPrompt={props.onResetSegmentPrompt}
      onSavePrompts={props.onSavePrompts}
      onUploadFirstSegment={props.onUploadFirstSegment}
      onExtractTailFrame={props.onExtractTailFrame}
    />
  )
}
