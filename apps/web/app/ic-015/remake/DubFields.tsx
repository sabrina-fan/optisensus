'use client'

import { useEffect, useRef, useState } from 'react'
import {
  availableProfiles,
  automaticCount,
  dubCost,
  feeMessage,
  requiredTools,
  type DubPurpose,
} from '../../../lib/ic-dub.ts'
import { modelSettingsBase, fetchModelCapabilities } from '../../../lib/model-settings-client.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import type { DubSettings, PopostVoice } from '../../../lib/popost-types.ts'
import { uploadAssetMedia } from '../../../lib/remake-upload.ts'
import { isWriteDenied } from './remake-request-control.ts'
import audioStyles from './RemakeAudio.module.css'
import fileStyles from './RemakeFileControl.module.css'
import styles from './Remake.module.css'

type Scope = { workspaceId: string; projectId: string }
type Draft = { dub: DubSettings; voice: PopostVoice; recordings: (string | null)[]; volume: number }
type Catalog = Partial<Record<DubPurpose, ModelCapability[] | null>>
const labels: Record<DubPurpose, string> = {
  'speech.vad': '人声检测配置',
  'audio.separation': '分离配置',
  'speech.synthesize': '旁白模型',
}

function useDirectory(workspaceId: string, key: string) {
  const [attempt, reload] = useState(0)
  const [result, set] = useState<{ scope: string; profiles: Catalog }>()
  const scope = JSON.stringify([workspaceId, key, attempt])
  useEffect(() => {
    if (!key) return
    let live = true
    const base = modelSettingsBase(workspaceId, 'ic')
    const purposes = key.split(',') as DubPurpose[]
    void Promise.all(
      purposes.map(async (purpose) => {
        try {
          return [purpose, availableProfiles(await fetchModelCapabilities(base, purpose), purpose)] as const
        } catch {
          return [purpose, null] as const
        }
      }),
    ).then((entries) => {
      if (live) set({ scope, profiles: Object.fromEntries(entries) })
    })
    return () => {
      live = false
    }
  }, [workspaceId, key, scope])
  return { profiles: result?.scope === scope ? result.profiles : {}, retry: () => reload((n) => n + 1) }
}

type Requirement = [DubPurpose, string | null]
function requiredProfiles(draft: Draft | null, count: number, hasAudio: boolean) {
  const required: Requirement[] = []
  if (!draft) return required
  const tools = requiredTools(draft.dub, draft.volume, count, hasAudio)
  if (tools.separate) required.push(['audio.separation', draft.dub.separationProfile])
  if (tools.vad) required.push(['speech.vad', draft.dub.vadProfile])
  if (count) required.push(['speech.synthesize', draft.voice.profileKey])
  return required
}

function profileIssues(required: Requirement[], profiles: Catalog, issues: string[]) {
  for (const [purpose, id] of required) {
    const list = profiles[purpose]
    const name = labels[purpose]
    if (list === undefined) issues.push('正在读取' + name + '…')
    else if (list === null) issues.push(name + '加载失败，请刷新目录。')
    else if (!list.length) issues.push(name + '暂无可用授权。')
    else if (!list.some((p) => p.profileKey === id)) issues.push('请选择有效的' + name + '。')
  }
}

function recordingIssues(draft: Draft, count: number, issues: string[]) {
  if (!count && !draft.recordings.some(Boolean)) issues.push('请上传实录或开启自动旁白。')
  if (draft.recordings.some((id) => id !== null && !/^[\w.:-]{1,128}$/u.test(id)))
    issues.push('录音版本无效。')
}

function voiceOptions(profiles: Catalog, draft: Draft | null, count: number) {
  const tts = profiles['speech.synthesize']?.find((p) => p.profileKey === draft?.voice.profileKey)
  const voices = tts?.parameters.voice?.enum
  const voice = draft?.voice.voice
  const invalid = count && tts && (!voice || (voices && !voices.includes(voice)))
  return { voices, invalid }
}

export function useDubOptions(workspaceId: string, draft: Draft | null, hasAudio: boolean) {
  const count = draft ? automaticCount(draft.voice, draft.recordings) : 0
  const required = requiredProfiles(draft, count, hasAudio)
  const directory = useDirectory(workspaceId, required.map(([purpose]) => purpose).join(','))
  const { voices, invalid } = voiceOptions(directory.profiles, draft, count)
  const issues: string[] = []
  if (draft) {
    recordingIssues(draft, count, issues)
    profileIssues(required, directory.profiles, issues)
    if (invalid) issues.push('请选择授权音色。')
  }
  return {
    ...directory,
    required,
    voices,
    count,
    issues,
    fees: draft ? dubCost(draft.dub, draft.volume, count, hasAudio) : [],
  }
}

type DubUploadProps = {
  scope: Scope
  label: string
  disabled: boolean
  revoked?: boolean
  onChange: (id: string) => void
  onBusy: (busy: boolean) => boolean | void
  onWriteDenied?: (() => void) | undefined
  reference?: boolean
}

function uploadFileKind(file: File, reference: boolean): 'audio' | 'video' | null {
  if (file.type.startsWith('audio/')) return 'audio'
  if (reference && file.type.startsWith('video/')) return 'video'
  return null
}

function useDubUpload({
  scope,
  revoked,
  onChange,
  onBusy,
  onWriteDenied,
  reference,
}: Omit<DubUploadProps, 'label' | 'disabled'>) {
  const [message, setMessage] = useState('')
  const scopeKey = JSON.stringify([scope.workspaceId, scope.projectId])
  const latest = useRef({ scopeKey, revoked })
  latest.current = { scopeKey, revoked }
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  async function upload(file: File) {
    const kind = uploadFileKind(file, reference ?? false)
    if (!kind) return setMessage('文件类型不支持，请重新选择。')
    if (onBusy(true) === false) return
    const activeScope = scopeKey
    const stillCurrent = () =>
      mounted.current && latest.current.scopeKey === activeScope && !latest.current.revoked
    setMessage('上传中…')
    try {
      const result = await uploadAssetMedia(scope.workspaceId, scope.projectId, file, kind)
      if (!stillCurrent()) return
      if (!result.ok) {
        if (isWriteDenied(result.error)) onWriteDenied?.()
        return setMessage(result.error.message)
      }
      onChange(result.value.versionId)
      setMessage('')
    } catch {
      if (stillCurrent()) setMessage('上传失败，请检查网络与素材格式。')
    } finally {
      onBusy(false)
    }
  }
  return { message, upload }
}

export function DubUpload(props: DubUploadProps) {
  const { message, upload } = useDubUpload(props)
  return (
    <label className={styles.field}>
      {props.label}
      <span className={fileStyles.dubUpload}>
        选择文件
        <input
          type="file"
          aria-label={props.label}
          accept={props.reference ? 'video/*,audio/*' : 'audio/*'}
          disabled={props.disabled}
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void upload(file)
          }}
        />
      </span>
      {message && <span role="status">{message}</span>}
    </label>
  )
}

type Options = ReturnType<typeof useDubOptions>
type FieldProps = {
  draft: Draft
  options: Options
  onChange: (patch: Partial<Draft>) => void
  disabled: boolean
  hasAudio: boolean
  hideVolume?: boolean
}

function BackgroundMix({ draft: { dub }, disabled, onChange }: FieldProps) {
  const patch = (p: Partial<DubSettings>) => onChange({ dub: { ...dub, ...p } })
  return (
    <>
      <label className={styles.field}>
        混音方式
        <select
          className={styles.select}
          value={dub.mode}
          disabled={disabled}
          onChange={(e) => patch({ mode: e.target.value === 'separate' ? 'separate' : 'compatible' })}
        >
          <option value="compatible">原版兼容 · 压低原片人声</option>
          <option value="separate">分离人声 · 保留背景</option>
        </select>
      </label>
      {dub.mode === 'separate' && (
        <label className={styles.field}>
          分离场景
          <select
            className={styles.select}
            value={dub.scene}
            disabled={disabled}
            onChange={(e) => patch({ scene: e.target.value as DubSettings['scene'] })}
          >
            {Object.entries({
              Audio: '通用',
              Narrate: '口播',
              Music: '音乐',
              Drama: '短剧',
              Game: '游戏',
            }).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  )
}

function Narration({ draft: { dub, voice }, disabled, onChange, hasAudio, options }: FieldProps) {
  const patch = (p: Partial<DubSettings>) => onChange({ dub: { ...dub, ...p } })
  return (
    <>
      {' '}
      <label className={styles.field}>
        <span>
          <input
            type="checkbox"
            checked={voice.enabled}
            disabled={disabled}
            onChange={(e) =>
              onChange({
                voice: { enabled: e.target.checked, voice: null, profileKey: null, parameters: {} },
              })
            }
          />{' '}
          自动旁白
        </span>
      </label>
      {hasAudio && options.count > 0 && (
        <label className={styles.field}>
          <span>
            <input
              type="checkbox"
              disabled={disabled}
              checked={dub.align}
              onChange={(e) => patch({ align: e.target.checked })}
            />{' '}
            对齐原片节奏
          </span>
        </label>
      )}
    </>
  )
}

function VoiceField({ draft: { voice }, options, disabled, onChange }: FieldProps) {
  return (
    <label className={styles.field}>
      授权音色
      {options.voices ? (
        <select
          className={styles.select}
          disabled={disabled}
          value={voice.voice ?? ''}
          onChange={(e) => onChange({ voice: { ...voice, voice: e.target.value || null } })}
        >
          <option value="">请选择</option>
          {options.voices.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      ) : (
        <input
          className={styles.input}
          disabled={disabled || !voice.profileKey}
          placeholder="已授权音色名称"
          value={voice.voice ?? ''}
          onChange={(e) => onChange({ voice: { ...voice, voice: e.target.value || null } })}
        />
      )}
    </label>
  )
}

function Profiles(props: FieldProps) {
  const {
    draft: { dub },
    options,
    disabled,
    onChange,
  } = props
  const patch = (p: Partial<DubSettings>) => onChange({ dub: { ...dub, ...p } })
  function choose(purpose: DubPurpose, id: string) {
    if (purpose === 'speech.synthesize')
      onChange({ voice: { enabled: true, profileKey: id || null, voice: null, parameters: {} } })
    else if (purpose === 'speech.vad') patch({ vadProfile: id || null })
    else patch({ separationProfile: id || null })
  }
  return (
    <div className={styles.extractForm}>
      {options.required.map(([purpose, id]) => (
        <label key={purpose} className={styles.field}>
          {labels[purpose]}
          <select
            className={styles.select}
            disabled={disabled}
            value={id ?? ''}
            onChange={(e) => choose(purpose, e.target.value)}
          >
            <option value="">请选择</option>
            {options.profiles[purpose]?.map((p) => (
              <option key={p.profileKey} value={p.profileKey}>
                {p.displayName} · v{p.configVersion}
              </option>
            ))}
          </select>
        </label>
      ))}
      {options.count > 0 && <VoiceField {...props} />}
      <button type="button" className={styles.button} disabled={disabled} onClick={options.retry}>
        刷新目录
      </button>
    </div>
  )
}

function mixHint(hasAudio: boolean, { volume, dub }: Draft) {
  if (!hasAudio) return '原片无音轨。'
  if (!volume) return '只用新配音。'
  return dub.mode === 'compatible'
    ? '压低人声时也会压低背景，可能残留原话。'
    : '与说话声重叠的短音效可能变弱或消失，建议先试听。分离失败会停止，可手动改选兼容混音。'
}

export function DubFields(props: FieldProps) {
  const {
    draft: { volume },
    options,
    onChange,
    disabled,
    hasAudio,
    hideVolume = false,
  } = props
  return (
    <>
      <div className={styles.extractForm}>
        {hasAudio && !hideVolume && (
          <label className={styles.field}>
            背景音量（%）
            <input
              className={styles.input}
              type="number"
              min={0}
              max={100}
              value={volume}
              disabled={disabled}
              onChange={(e) =>
                onChange({ volume: Math.min(100, Math.max(0, Math.round(Number(e.target.value)))) })
              }
            />
          </label>
        )}
        {hasAudio && volume > 0 && <BackgroundMix {...props} />}
        <Narration {...props} />
      </div>
      {options.required.length > 0 && <Profiles {...props} />}
      <p className={`${styles.hint} ${audioStyles.hint}`}>
        {mixHint(hasAudio, props.draft)} 实录优先并保持原速，超出镜头时长需缩短。自动旁白仅补未录音的镜头。
      </p>
      <p className={styles.muted}>预览与导出均按已保存版本执行。{feeMessage(options.fees)}</p>
      {options.issues.length > 0 && (
        <p className={styles.errorText} role="status">
          {options.issues.join(' ')}
        </p>
      )}
    </>
  )
}
