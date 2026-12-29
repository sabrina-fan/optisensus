'use client'
import { EmbeddedConversation } from './EmbeddedChatConversation.tsx'
import { EmbeddedMediaConversation } from './EmbeddedMediaConversation.tsx'
import type { AssistantRunProps } from './run-panel-types.ts'
import { type useRunPanelState } from './use-run-panel.ts'
import { conversationKey, mediaConversationKey } from './request-scope.ts'

type Settings = ReturnType<typeof useRunPanelState>

export function EmbeddedPanel(props: AssistantRunProps & { settings: Settings }) {
  const { canvas, settings } = props
  if (settings.media && canvas && settings.profile) {
    return (
      <EmbeddedMediaConversation
        key={mediaConversationKey({
          workspaceId: props.workspaceId,
          canvasId: canvas.id,
          canvasVersion: canvas.version,
          grantId: settings.media.id,
          grantRevision: settings.media.revision,
          profileSwitch: settings.profileSwitch,
        })}
        {...props}
        canvas={canvas}
        profile={settings.profile}
        settings={settings}
      />
    )
  }
  return (
    <EmbeddedConversation
      key={conversationKey({
        workspaceId: props.workspaceId,
        canvasId: canvas?.id,
        canvasVersion: canvas?.version,
        grantSwitch: settings.grantSwitch,
        profileSwitch: settings.profileSwitch,
      })}
      {...props}
      settings={settings}
    />
  )
}
