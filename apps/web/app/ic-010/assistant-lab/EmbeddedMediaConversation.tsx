'use client'
import type { RefObject } from 'react'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import { Composer, EmptyState } from './EmbeddedParts.tsx'
import { MediaTurns } from './MediaTurns.tsx'
import { ModelTechnicalDetails } from './ModelTechnicalDetails.tsx'
import { ReferenceFields } from './ReferenceFields.tsx'
import { ReasoningField } from './RunForm.tsx'
import type { AssistantGrant } from './assistant-types.ts'
import type { AssistantRunProps } from './run-panel-types.ts'
import { useMediaChat } from './use-media-chat.ts'
import { type useRunPanelState } from './use-run-panel.ts'
import { useStreamRef } from './use-stream-ref.ts'
import styles from './AssistantLab.module.css'

type Settings = ReturnType<typeof useRunPanelState>

function MediaOptions(props: {
  chat: ReturnType<typeof useMediaChat>
  canvas: CanvasProject
  profile: ModelCapability
  settings: Settings
}) {
  return (
    <>
      <div className={styles.optionFields}>
        <ReasoningField state={props.chat} />
      </div>
      <ReferenceFields state={props.chat} canvas={props.canvas} readable={props.settings.readable} />
      <ModelTechnicalDetails selected={props.profile} />
    </>
  )
}

function MediaLog(props: {
  chat: ReturnType<typeof useMediaChat>
  canvas: CanvasProject
  grant: AssistantGrant
  workspaceId: string
  profileKey: string
  canWrite: boolean
  stream: RefObject<HTMLDivElement | null>
}) {
  const { chat } = props
  const turns = chat.history?.turns ?? []
  return (
    <div ref={props.stream} className={styles.chatStream}>
      <div data-testid="history-transcript" className={styles.chatTurns}>
        <MediaTurns
          chat={chat}
          workspaceId={props.workspaceId}
          canvas={props.canvas}
          grant={props.grant}
          canWrite={props.canWrite}
          profileKey={props.profileKey}
        />
      </div>
      {turns.length === 0 && !props.grant.allowedTools.includes('hypit_build_svml') ? <EmptyState /> : null}
      {chat.error ? (
        <p role="alert" className={styles.chatError}>
          {chat.error}
        </p>
      ) : null}
    </div>
  )
}

export function EmbeddedMediaConversation(
  props: AssistantRunProps & { canvas: CanvasProject; profile: ModelCapability; settings: Settings },
) {
  const { canvas, profile, settings } = props
  const chat = useMediaChat({
    workspaceId: props.workspaceId,
    canvasId: canvas.id,
    grantId: settings.selectedGrantId,
    profile,
    onMutated: props.onMutated,
    refresh: props.refresh,
  })
  const stream = useStreamRef()
  const grant = settings.media
  if (!grant) return null
  const disabled = !props.canWrite || chat.pending || chat.unavailable
  return (
    <section className={`${styles.panel} ${styles.embeddedPanel}`} data-testid="assistant-run-panel">
      <MediaLog
        chat={chat}
        canvas={canvas}
        grant={grant}
        workspaceId={props.workspaceId}
        profileKey={profile.profileKey}
        canWrite={props.canWrite}
        stream={stream}
      />
      <Composer
        capabilities={settings.capabilities}
        profileKey={settings.profileKey}
        activeGrants={settings.activeGrants}
        selectedGrantId={settings.selectedGrantId}
        message={chat.message}
        running={chat.running}
        disabled={disabled}
        inputDisabled={chat.running}
        options={<MediaOptions chat={chat} canvas={canvas} profile={profile} settings={settings} />}
        onProfileChange={settings.setProfileKey}
        onGrantChange={settings.setSelectedGrantId}
        onMessageChange={chat.setMessage}
        onRun={chat.run}
      />
    </section>
  )
}
