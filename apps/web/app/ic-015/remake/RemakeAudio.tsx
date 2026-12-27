'use client'

import { useCallback, useState } from 'react'
import { defaultDub, feeMessage, voiceForSave } from '../../../lib/ic-dub.ts'
import type { ReplicaAudio, ReplicaDub, RemakePlanDetail } from '../../../lib/remake-plan-types.ts'
import { DubFields, DubUpload, useDubOptions } from './DubFields.tsx'
import styles from './Remake.module.css'

type Text = { heading: string; body: string }
export type SoundPatch = { audio: ReplicaAudio; shots?: ({ index: number } & Text)[] }
export function useRemakeAudio(workspaceId: string, detail: RemakePlanDetail | null) {
  const [draft, setDraft] = useState<ReplicaAudio | null>(null)
  const [previousDub, rememberDub] = useState<ReplicaDub | null>(null)
  const [texts, setTexts] = useState<Record<number, Text>>({})
  const audio = draft ?? detail?.version.snapshot.audio
  const shots = detail?.version.snapshot.shots ?? []
  const hasAudio = detail?.plan.analysis?.sound.hasAudio ?? true
  const dub =
    audio?.sound === 'dub' ? { ...audio, recordings: shots.map((_, i) => audio.recordings[i] ?? null) } : null
  const options = useDubOptions(workspaceId, dub, hasAudio)
  const empty =
    dub?.voice.enabled &&
    shots.some((s, i) => {
      const text = texts[i] ?? s
      return !dub.recordings[i] && !text.heading.trim() && !text.body.trim()
    })
  const dirty = !!draft || Object.keys(texts).length > 0
  const invalid = !!empty || options.issues.length > 0
  const reset = useCallback(() => {
    setDraft(null)
    rememberDub(null)
    setTexts({})
  }, [])
  function confirmRun() {
    return (
      !dirty &&
      !invalid &&
      (!options.fees.length || window.confirm(feeMessage(options.fees) + '\n确认使用已保存的配音设置继续？'))
    )
  }
  return {
    audio,
    previousDub,
    rememberDub,
    dub,
    hasAudio,
    options,
    dirty,
    invalid,
    empty,
    texts,
    setTexts,
    setDraft,
    reset,
    confirmRun,
  }
}

function newDub(volume: number): ReplicaDub {
  return {
    sound: 'dub',
    volume,
    voice: { enabled: false, profileKey: null, voice: null, parameters: {} },
    dub: defaultDub(),
    recordings: [],
  }
}

export function RemakeAudio({
  scope,
  form,
  detail,
  disabled,
  onBusy,
  onSave,
}: {
  scope: { workspaceId: string; projectId: string }
  form: ReturnType<typeof useRemakeAudio>
  detail: RemakePlanDetail
  disabled: boolean
  onBusy: (v: boolean) => void
  onSave: (patch: SoundPatch) => void
}) {
  const { audio, dub, hasAudio, options, setDraft, texts } = form
  if (!audio) return null
  const mode = audio.sound === 'dub' && !audio.volume ? 'voice' : audio.sound
  const sourceVolume = audio.volume || 100
  function select(value: string) {
    if (value === 'original' || value === 'silent') {
      if (dub) form.rememberDub(dub)
      setDraft({ sound: value, volume: sourceVolume })
    } else
      setDraft({
        ...(dub ?? form.previousDub ?? newDub(100)),
        volume: value === 'voice' ? 0 : sourceVolume,
      })
  }
  const updates = Object.entries(texts).map(([index, text]) => ({ index: Number(index), ...text }))
  return (
    <div className={styles.extractBox + ' ' + styles.dub} data-testid="replica-dub">
      <div className={styles.panelHeader}>
        <h3>声音与配音</h3>
        <span className={styles.muted}>
          {form.dirty ? '尚未保存' : '已保存 · v' + detail.version.version}
        </span>
      </div>
      <div className={styles.extractForm}>
        <label className={styles.field}>
          声音方式
          <select
            className={styles.select}
            disabled={disabled}
            value={mode}
            onChange={(e) => select(e.target.value)}
          >
            <option value="original" disabled={!hasAudio}>
              保留原声
            </option>
            <option value="dub" disabled={!hasAudio}>
              换配音，保留背景
            </option>
            <option value="voice">只用新配音</option>
            <option value="silent">静音</option>
          </select>
        </label>
        {mode === 'original' && hasAudio && (
          <label className={styles.field}>
            原声音量（%）
            <input
              className={styles.input}
              type="number"
              min={0}
              max={100}
              value={audio.volume}
              disabled={disabled}
              onChange={(e) =>
                setDraft({ ...audio, volume: Math.min(100, Math.max(0, Math.round(Number(e.target.value)))) })
              }
            />
          </label>
        )}
        {!dub && (
          <p className={styles.hint}>{!hasAudio ? '原片无音轨。' : ''}不调用人声检测、分离或旁白合成。</p>
        )}
      </div>
      {dub && (
        <>
          <DubFields
            draft={dub}
            options={options}
            hasAudio={hasAudio}
            hideVolume={mode === 'voice'}
            disabled={disabled}
            onChange={(p) => setDraft({ ...dub, ...p })}
          />
          {detail.version.snapshot.shots.map((shot, index) => {
            const text = texts[index] ?? { heading: shot.heading, body: shot.body }
            const record = (id: string) =>
              setDraft({ ...dub, recordings: dub.recordings.map((v, i) => (index === i ? id || null : v)) })
            const edit = (patch: Partial<Text>) => form.setTexts({ ...texts, [index]: { ...text, ...patch } })
            return (
              <div key={shot.index} className={styles.extractForm}>
                <label className={styles.field}>
                  第 {index + 1} 镜录音版本 · {(shot.frames / 30).toFixed(2)} 秒
                  <input
                    className={styles.input}
                    disabled={disabled}
                    placeholder={dub.voice.enabled ? '留空使用旁白' : '留空不配音'}
                    value={dub.recordings[index] ?? ''}
                    onChange={(e) => record(e.target.value.trim())}
                  />
                </label>
                <DubUpload
                  scope={scope}
                  label={'上传第 ' + (index + 1) + ' 镜实录'}
                  onChange={record}
                  disabled={disabled}
                  onBusy={onBusy}
                />
                {dub.voice.enabled && !dub.recordings[index] && (
                  <>
                    <label className={styles.field}>
                      镜头标题（参与朗读）
                      <input
                        className={styles.input}
                        disabled={disabled}
                        maxLength={120}
                        value={text.heading}
                        onChange={(e) => edit({ heading: e.target.value })}
                      />
                    </label>
                    <label className={styles.field}>
                      镜头正文（参与朗读）
                      <input
                        className={styles.input}
                        disabled={disabled}
                        maxLength={600}
                        value={text.body}
                        onChange={(e) => edit({ body: e.target.value })}
                      />
                    </label>
                  </>
                )}
              </div>
            )
          })}
          {form.empty && <p className={styles.errorText}>请为没有录音的镜头填写标题或正文。</p>}
          {updates.length > 0 && (
            <p className={styles.hint}>保存时会同步修改对应镜头的标题与正文，请重新复核。</p>
          )}
        </>
      )}
      <div className={styles.importControls}>
        <button
          type="button"
          className={styles.primaryButton}
          disabled={disabled || !form.dirty || form.invalid}
          onClick={() =>
            onSave({
              audio: dub ? { ...dub, voice: voiceForSave(dub.voice, dub.recordings) } : audio,
              ...(updates.length && dub ? { shots: updates } : {}),
            })
          }
        >
          保存声音设置
        </button>
        {form.dirty && (
          <button type="button" className={styles.button} disabled={disabled} onClick={form.reset}>
            放弃修改
          </button>
        )}
      </div>
    </div>
  )
}
