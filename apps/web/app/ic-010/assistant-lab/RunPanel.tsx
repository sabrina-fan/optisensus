'use client'
import { EmbeddedPanel } from './EmbeddedRunPanel.tsx'
import { LabConversation, LabMediaConversation } from './LabConversation.tsx'
import type { AssistantRunProps } from './run-panel-types.ts'
import { useRunPanelState } from './use-run-panel.ts'

function conversationKey(props: AssistantRunProps, state: ReturnType<typeof useRunPanelState>) {
  return JSON.stringify([
    props.workspaceId,
    props.canvas?.id,
    props.canvas?.version,
    state.selectedGrantId,
    state.grant?.revision,
    state.profileKey,
    state.profile?.configVersion,
  ])
}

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
        key={JSON.stringify([
          props.workspaceId,
          state.media.revision,
          canvas.id,
          canvas.version,
          state.media.id,
          state.profileKey,
          state.profile.configVersion,
        ])}
        {...props}
        canvas={canvas}
        profile={state.profile}
        settings={state}
      />
    )
  return <LabConversation key={conversationKey(props, state)} {...props} settings={state} />
}
