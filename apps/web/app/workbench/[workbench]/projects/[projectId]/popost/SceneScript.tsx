import { useState } from 'react'
import type { PopostDraft } from '../../../../../../lib/popost-types.ts'
import { defaultSpec } from '../../../../../../lib/popost-model.ts'
import { splitScenes } from '../../../../../../lib/ic/popost/scenes.ts'
import type { PopostWorkspaceController } from './use-popost-workspace.ts'
import styles from './popost.module.css'

type Props = {
  controller: PopostWorkspaceController
  disabled: boolean
  select: (index: number) => void
}

const example = JSON.stringify(defaultSpec().scenes)

function useScript({ controller, select }: Props) {
  const { state, actions } = controller
  const { spec } = state.draft
  const script = spec.script ?? ''
  const [error, setError] = useState('')
  const [previous, remember] = useState<PopostDraft>()
  const replace = !!state.detail || !!state.transfer || JSON.stringify(spec.scenes) !== example
  function split() {
    try {
      const scenes = splitScenes(script)
      if (
        replace &&
        !window.confirm(
          '按文案重新拆分？当前分镜和配套素材将被替换，请先保存需要保留的修改。已保存的原工程仍可在最近工程中打开。',
        )
      )
        return
      remember(replace ? state.draft : undefined)
      actions.splitDraft(scenes)
      setError('')
      select(0)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法拆分，请检查文案。')
    }
  }
  function restore() {
    if (!previous || !window.confirm('恢复拆分前的草稿？当前未保存的修改会被替换。')) return
    actions.importDraft(previous)
    remember(undefined)
    setError('')
    select(0)
  }
  function edit(value: string) {
    setError('')
    actions.updateSpec({ script: value || null })
  }
  return { script, edit, replace, split, error, restore: previous && !state.detail ? restore : null }
}

export function SceneScript(props: Props) {
  const { disabled } = props
  const { script, edit, replace, split, error, restore } = useScript(props)
  return (
    <div className={styles.fieldWide}>
      <label className={styles.field}>
        <span>分镜文案 · 每行一镜，可用「标题｜正文」</span>
        <textarea
          rows={3}
          data-testid="popost-script-input"
          disabled={disabled}
          value={script}
          onChange={(e) => edit(e.target.value)}
        />
      </label>
      <div className={styles.sceneToolbar}>
        <span className={styles.small}>长行自动分段，最多 12 镜</span>
        <button
          className={styles.smallButton}
          type="button"
          disabled={disabled || !script.trim()}
          onClick={split}
        >
          {replace ? '重新拆分' : '拆分文案'}
        </button>
      </div>
      {restore && (
        <button className={styles.smallButton} type="button" disabled={disabled} onClick={restore}>
          恢复拆分前草稿
        </button>
      )}
      {error && (
        <span role="alert" className={styles.errorLine}>
          {error}
        </span>
      )}
    </div>
  )
}

export function SceneMoves({ controller, disabled, active, select }: Props & { active: number }) {
  function move(direction: -1 | 1) {
    if (controller.actions.moveScene(active, direction)) select(active + direction)
  }
  return (
    <div className={styles.buttonRow} role="group" aria-label="调整镜头顺序">
      <button
        className={styles.smallButton}
        type="button"
        disabled={disabled || active === 0}
        onClick={() => move(-1)}
      >
        前移
      </button>
      <button
        className={styles.smallButton}
        type="button"
        disabled={disabled || active === controller.state.draft.spec.scenes.length - 1}
        onClick={() => move(1)}
      >
        后移
      </button>
    </div>
  )
}
