'use client'
import type { BundleResource } from '../../../../../../lib/bundles.ts'
import { useState } from 'react'
import { CyBundlePicker } from '../../../../gallery/CyBundlePicker.tsx'
import { projectMedia, readMedia } from '../../../../gallery/cy-assets.ts'
import type { EditorSoundState } from './use-editor-sound.ts'
async function replace(
  r: BundleResource,
  workspaceId: string,
  projectId: string,
  state: EditorSoundState,
  actionId: string,
) {
  const { author, license, source } = r.payload
  const media = r.media.find((m) => m.key === 'audio')
  if (typeof author !== 'string' || typeof source !== 'string' || license !== 'CC0-1.0' || !media)
    throw new Error('授权不完整')
  const blob = await readMedia(workspaceId, r, 'audio')
  const asset = await projectMedia(workspaceId, projectId, r, blob, 'audio')
  for (const entry of state.draft.externalSounds)
    if (entry.actionId === actionId) state.removeExternal(entry.key)
  state.addExternal(
    {
      ...asset,
      id: asset.assetId,
      name: r.title,
      contentType: blob.type,
      sha256: media.sha256,
      byteSize: blob.size,
    },
    { actionId, source, author, license },
  )
  return '已替换草稿动作音效，请保存音效修订'
}
export function BundleSound({
  workspaceId,
  projectId,
  state,
  canWrite,
}: {
  workspaceId: string
  projectId: string
  state: EditorSoundState
  canWrite: boolean
}) {
  const [target, set] = useState('')
  const actions = state.plan?.actions ?? []
  const actionId = target || actions[0]?.id || ''
  return (
    <CyBundlePicker
      workspaceId={workspaceId}
      kind="cy-sound"
      disabled={!canWrite || !!state.busy || !actions.some((a) => a.id === actionId)}
      controls={
        <label>
          替换动作{' '}
          <select value={actionId} onChange={(e) => set(e.target.value)}>
            {actions.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label} · 帧 {a.frame}
              </option>
            ))}
          </select>
        </label>
      }
      actions={(item) =>
        item.payload.role !== 'effect' || item.payload.license !== 'CC0-1.0'
          ? []
          : [
              {
                label: '替换动作音效',
                apply: (r) => replace(r, workspaceId, projectId, state, actionId),
              },
            ]
      }
    />
  )
}
