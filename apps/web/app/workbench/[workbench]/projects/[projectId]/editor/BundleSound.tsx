'use client'
import { useState } from 'react'
import { cyProjectLink } from '../../../../cy-start/cy-links.ts'
import { useSoundPicker, type PickerProps } from './use-editor-sound-picker.ts'
import { CyBundlePicker } from '../../../../gallery/CyBundlePicker.tsx'
import styles from './sound-picker.module.css'
function Manual({ props, picker }: { props: PickerProps; picker: ReturnType<typeof useSoundPicker> }) {
  const [target, set] = useState('')
  const actions = props.state.plan?.actions ?? []
  const actionId = actions.find((a) => a.id === target)?.id ?? actions[0]?.id ?? ''
  return (
    <CyBundlePicker
      workspaceId={props.workspaceId}
      kind="cy-sound"
      disabled={picker.disabled || !actionId}
      controls={
        <label>
          替换动作{' '}
          <select value={actionId} disabled={picker.disabled} onChange={(e) => set(e.target.value)}>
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
          : [{ label: '替换动作音效', apply: (item) => picker.run({ item, actionId }) }]
      }
    />
  )
}

export function BundleSound(props: PickerProps) {
  const picker = useSoundPicker(props)
  const { state, workspaceId, projectId, canWrite } = props
  const registered = state.draft.externalSounds.filter((item) => item.actionId !== 'music')
  return (
    <div className={styles.picker}>
      <div className={styles.bar}>
        {canWrite && (
          <button
            type="button"
            className="os-button os-button--primary"
            disabled={picker.disabled || !picker.cues.length}
            onClick={() => void picker.run()}
          >
            {state.busy === 'pick' ? '正在匹配…' : '自动匹配动作音效'}
          </button>
        )}
        <a
          target="_blank"
          rel="noopener"
          href={cyProjectLink(workspaceId, projectId, 'library') + '#auto-select'}
        >
          素材库选镜
        </a>
      </div>
      <div role="status" data-testid="sound-picker-status">
        {picker.message ||
          (state.draft.profile === 'off'
            ? '已关闭动作音效'
            : registered.length
              ? `已配置 ${registered.length} 个动作 · 保留手选和配乐`
              : '仅填入启用的空位，未匹配的动作沿用内置声。')}
      </div>
      <Manual props={props} picker={picker} />
    </div>
  )
}
