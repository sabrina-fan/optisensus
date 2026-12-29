'use client'
import { EmbeddedPanel } from './EmbeddedRunPanel.tsx'
import { LabConversation, LabMediaConversation } from './LabConversation.tsx'
import type { AssistantRunProps } from './run-panel-types.ts'
import { useRunPanelState } from './use-run-panel.ts'
import { conversationKey, mediaConversationKey } from './request-scope.ts'

export function RunPanel(props: AssistantRunProps) {
  const { canvas } = props
  const state = useRunPanelState({
    workspaceId: props.workspaceId,
    canvas,
    grants: props.grants,
  })
  if (props.embedded) return <EmbeddedPanel {...props} settings={state} />
  if (state.media && canvas && state.profile)
    return (
      <LabMediaConversation
        key={mediaConversationKey({
          workspaceId: props.workspaceId,
          canvasId: canvas.id,
          canvasVersion: canvas.version,
          grantId: state.media.id,
          grantRevision: state.media.revision,
          profileSwitch: state.profileSwitch,
        })}
        {...props}
        canvas={canvas}
        profile={state.profile}
        settings={state}
      />
    )
  return (
    <LabConversation
      key={conversationKey({
        workspaceId: props.workspaceId,
        canvasId: canvas?.id,
        canvasVersion: canvas?.version,
        grantSwitch: state.grantSwitch,
        profileSwitch: state.profileSwitch,
      })}
      {...props}
      settings={state}
    />
  )
}
