'use client'
import { useMemo, useState } from 'react'
import { EmbeddedPanel } from './EmbeddedRunPanel.tsx'
import { LabConversation, LabMediaConversation } from './LabConversation.tsx'
import type { AssistantRunProps } from './run-panel-types.ts'
import { useRunPanelState } from './use-run-panel.ts'

function conversationKey(
  props: AssistantRunProps,
  state: ReturnType<typeof useRunPanelState>,
  profileSwitch: number,
) {
  return JSON.stringify([
    props.workspaceId,
    props.canvas?.id,
    props.canvas?.version,
    state.selectedGrantId,
    state.grant?.revision,
    profileSwitch,
  ])
}

export function RunPanel(props: AssistantRunProps) {
  const { canvas } = props
  const state = useRunPanelState({
    workspaceId: props.workspaceId,
    canvas,
    grants: props.grants,
  })
  const [profileSwitch, setProfileSwitch] = useState(0)
  const settings = useMemo(
    () => ({
      ...state,
      profileSwitch,
      setProfileKey: (key: string) => {
        if (key !== state.profileKey) setProfileSwitch((value) => value + 1)
        state.setProfileKey(key)
      },
    }),
    [state, profileSwitch],
  )
  if (props.embedded) return <EmbeddedPanel {...props} settings={settings} />
  if (state.media && canvas && state.profile)
    return (
      <LabMediaConversation
        key={JSON.stringify([
          props.workspaceId,
          state.media.revision,
          canvas.id,
          canvas.version,
          state.media.id,
          profileSwitch,
        ])}
        {...props}
        canvas={canvas}
        profile={state.profile}
        settings={settings}
      />
    )
  return <LabConversation key={conversationKey(props, state, profileSwitch)} {...props} settings={settings} />
}
