'use client'

import { useEffect, useMemo, useState } from 'react'
import { SOUND_LICENSE_OPTIONS, formatByteSize, shortDigest } from '../../../../../../lib/sound-model.ts'
import type { SoundAudioOption, SoundExternalDraft } from '../../../../../../lib/sound-draft-types.ts'
import type { SoundSnapshot } from '../../../../../../lib/sound-types.ts'
import type { EditorSoundState } from './use-editor-sound.ts'
import styles from './editor.module.css'
import sound from './editor-sound.module.css'

function assetKeyOf(asset: SoundAudioOption): string {
  return `${asset.id}:${asset.versionId}`
}

function licenseSelect(value: string, disabled: boolean, testId: string, onChange: (value: string) => void) {
  return (
    <select
      value={value}
      disabled={disabled}
      data-testid={testId}
      onChange={(event) => onChange(event.target.value)}
    >
      {SOUND_LICENSE_OPTIONS.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  )
}

function actionLabel(plan: SoundSnapshot, actionId: string): string {
  if (actionId === 'music') return '替换配乐'
  const action = plan.actions.find((entry) => entry.id === actionId)
  if (!action) return actionId
  return `${action.label} · 帧 ${action.frame} · 镜头 ${action.shotIndex + 1}`
}

function useExternalForm(plan: SoundSnapshot, audioOptions: readonly SoundAudioOption[]) {
  const [actionId, setActionId] = useState(plan.actions[0]?.id ?? '')
  const [assetKey, setAssetKey] = useState(audioOptions[0] ? assetKeyOf(audioOptions[0]) : '')
  const [source, setSource] = useState('')
  const [license, setLicense] = useState('UNLICENSED')
  const [author, setAuthor] = useState('')
  const actionValid = actionId === 'music' || plan.actions.some((action) => action.id === actionId)
  const assetValid = audioOptions.some((asset) => assetKeyOf(asset) === assetKey)
  useEffect(() => {
    if (!actionValid) setActionId(plan.actions[0]?.id ?? '')
  }, [actionValid, plan.actions])
  useEffect(() => {
    if (!assetValid) setAssetKey(audioOptions[0] ? assetKeyOf(audioOptions[0]) : '')
  }, [assetValid, audioOptions])
  const asset = audioOptions.find((entry) => assetKeyOf(entry) === assetKey)
  return {
    actionId,
    setActionId,
    assetKey,
    setAssetKey,
    source,
    setSource,
    license,
    setLicense,
    author,
    setAuthor,
    asset,
    reset: () => {
      setSource('')
      setAuthor('')
    },
  }
}

type ExternalFormState = ReturnType<typeof useExternalForm>
type ExternalPatch = Partial<Pick<SoundExternalDraft, 'source' | 'license' | 'author'>>

function ExternalTargetFields({
  form,
  plan,
  audioOptions,
  disabled,
}: {
  form: ExternalFormState
  plan: SoundSnapshot
  audioOptions: readonly SoundAudioOption[]
  disabled: boolean
}) {
  return (
    <>
      <label className={sound.compactField}>
        动作点
        <select
          value={form.actionId}
          disabled={disabled}
          data-testid="editor-sound-external-action"
          onChange={(event) => form.setActionId(event.target.value)}
        >
          <option value="music">替换配乐 · 移除后恢复固定配乐</option>
          {plan.actions.map((action) => (
            <option key={action.id} value={action.id}>
              {action.label} · 帧 {action.frame} · 镜头 {action.shotIndex + 1}
            </option>
          ))}
        </select>
      </label>
      <label className={sound.compactField}>
        音频素材
        <select
          value={form.assetKey}
          disabled={disabled}
          data-testid="editor-sound-external-asset"
          onChange={(event) => form.setAssetKey(event.target.value)}
        >
          {audioOptions.map((asset) => (
            <option key={assetKeyOf(asset)} value={assetKeyOf(asset)}>
              {asset.name}（{asset.fileName}）
            </option>
          ))}
        </select>
      </label>
    </>
  )
}

function ExternalRightsFields({ form, disabled }: { form: ExternalFormState; disabled: boolean }) {
  return (
    <>
      <label className={sound.compactField}>
        来源
        <input
          type="text"
          value={form.source}
          disabled={disabled}
          placeholder="例如：合成外部音效库"
          data-testid="editor-sound-external-source"
          onChange={(event) => form.setSource(event.target.value)}
        />
      </label>
      <label className={sound.compactField}>
        授权
        {licenseSelect(form.license, disabled, 'editor-sound-external-license', form.setLicense)}
      </label>
      <label className={sound.compactField}>
        作者（可选）
        <input
          type="text"
          value={form.author}
          disabled={disabled}
          data-testid="editor-sound-external-author"
          onChange={(event) => form.setAuthor(event.target.value)}
        />
      </label>
    </>
  )
}

function ExternalForm({
  state,
  plan,
  audioOptions,
}: {
  state: EditorSoundState
  plan: SoundSnapshot
  audioOptions: readonly SoundAudioOption[]
}) {
  const form = useExternalForm(plan, audioOptions)
  const disabled = state.busy !== null
  const canAdd = !disabled && form.asset !== undefined && form.source.trim().length > 0
  const add = () => {
    if (!form.asset || form.source.trim().length === 0) return
    if (form.actionId === 'music')
      for (const old of state.draft.externalSounds)
        if (old.actionId === 'music') state.removeExternal(old.key)
    state.addExternal(form.asset, {
      actionId: form.actionId,
      source: form.source.trim(),
      license: form.license,
      author: form.author.trim(),
    })
    form.reset()
  }
  if (audioOptions.length === 0) {
    return (
      <p className={styles.warning} data-testid="editor-sound-no-audio-assets">
        项目暂无可用音频素材；请先在素材库上传 WAV/MP3 等合成音频后再登记外部音效。
      </p>
    )
  }
  return (
    <div className={sound.soundExternalForm}>
      <ExternalTargetFields form={form} plan={plan} audioOptions={audioOptions} disabled={disabled} />
      <ExternalRightsFields form={form} disabled={disabled} />
      <button
        type="button"
        className="os-button os-button--ghost"
        disabled={!canAdd}
        data-testid="editor-sound-external-add"
        onClick={add}
      >
        登记外部音效
      </button>
    </div>
  )
}

function ExternalRowFields({
  entry,
  disabled,
  onPatch,
  onRemove,
}: {
  entry: SoundExternalDraft
  disabled: boolean
  onPatch: (value: ExternalPatch) => void
  onRemove: () => void
}) {
  return (
    <div className={sound.soundExternalFields}>
      <label className={sound.compactField}>
        来源
        <input
          type="text"
          value={entry.source}
          disabled={disabled}
          data-testid="editor-sound-external-item-source"
          onChange={(event) => onPatch({ source: event.target.value })}
        />
      </label>
      <label className={sound.compactField}>
        授权
        {licenseSelect(entry.license, disabled, 'editor-sound-external-item-license', (value) =>
          onPatch({ license: value }),
        )}
      </label>
      <label className={sound.compactField}>
        作者
        <input
          type="text"
          value={entry.author}
          disabled={disabled}
          data-testid="editor-sound-external-item-author"
          onChange={(event) => onPatch({ author: event.target.value })}
        />
      </label>
      <button
        type="button"
        className="os-button os-button--ghost"
        disabled={disabled}
        data-testid="editor-sound-external-remove"
        onClick={onRemove}
      >
        移除
      </button>
    </div>
  )
}

function ExternalRow({
  entry,
  plan,
  state,
  canWrite,
}: {
  entry: SoundExternalDraft
  plan: SoundSnapshot
  state: EditorSoundState
  canWrite: boolean
}) {
  const disabled = !canWrite || state.busy !== null
  return (
    <li
      className={sound.soundExternalItem}
      data-testid="editor-sound-external-item"
      data-action-id={entry.actionId}
      data-asset-id={entry.assetId}
      data-version-id={entry.versionId}
      data-license={entry.license}
      data-source={entry.source}
      data-author={entry.author}
      data-file-name={entry.fileName}
    >
      <div className={sound.soundRowMain}>
        <strong>{actionLabel(plan, entry.actionId)}</strong> · {entry.fileName || '音频素材'} ·{' '}
        {entry.contentType} · {formatByteSize(entry.byteSize)} · SHA-256{' '}
        <code>{shortDigest(entry.sha256, 12)}</code>
      </div>
      <ExternalRowFields
        entry={entry}
        disabled={disabled}
        onPatch={(value) => state.updateExternal(entry.key, value)}
        onRemove={() => state.removeExternal(entry.key)}
      />
    </li>
  )
}

export function EditorSoundExternal({
  state,
  plan,
  audioOptions,
  canWrite,
}: {
  state: EditorSoundState
  plan: SoundSnapshot
  audioOptions: readonly SoundAudioOption[]
  canWrite: boolean
}) {
  const entries = state.draft.externalSounds
  const countLabel = useMemo(() => `外部音效登记（${entries.length}）`, [entries.length])
  return (
    <div className={sound.soundExternalBlock} data-testid="editor-sound-external">
      <div className={styles.listHead}>
        <span className={styles.fieldLabel}>{countLabel}</span>
        <span className={styles.hint} data-testid="editor-sound-license-hint">
          仅 CC0-1.0 与 CC-BY-4.0 可入片；未授权素材保存会被拒绝且不会创建修订或平台输出。
        </span>
      </div>
      {canWrite ? <ExternalForm state={state} plan={plan} audioOptions={audioOptions} /> : null}
      {entries.length === 0 ? (
        <p className={styles.emptyNote} data-testid="editor-sound-external-empty">
          未登记外部音效：当前动作使用内置洁净室合成音效。
        </p>
      ) : (
        <ul className={styles.rows}>
          {entries.map((entry) => (
            <ExternalRow key={entry.key} entry={entry} plan={plan} state={state} canWrite={canWrite} />
          ))}
        </ul>
      )}
    </div>
  )
}
