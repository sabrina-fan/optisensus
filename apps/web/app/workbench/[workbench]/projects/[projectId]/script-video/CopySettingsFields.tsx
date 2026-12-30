'use client'

import {
  profileLabel,
  SCRIPT_VIDEO_QUALITIES,
  supportsQuality,
} from '../../../../../../lib/script-video-model.ts'
import type { ScriptModelProfile, ScriptVideoQuality } from '../../../../../../lib/script-video-types.ts'
import type { ScriptVideoDraft } from '../../../../../../lib/script-video-model.ts'
import detailStyles from './script-video-detail.module.css'
import styles from './script-video.module.css'

function nextProfileKey(
  checked: boolean,
  current: string | null,
  profiles: readonly ScriptModelProfile[],
): string | null {
  if (!checked || current !== null) return current
  return profiles[0]?.profileKey ?? null
}

function profileOptions(profiles: readonly ScriptModelProfile[]) {
  return profiles.map((profile) => (
    <option key={profile.profileKey} value={profile.profileKey}>
      {profileLabel(profile)}
    </option>
  ))
}

function ProfileGroups({ profiles }: { profiles: readonly ScriptModelProfile[] }) {
  const media = profiles.filter((p) => p.purpose === 'media.generate')
  const videos = profiles.filter((p) => p.purpose === 'video.generate')
  return (
    <>
      {profileOptions(profiles.filter((p) => p.purpose === 'script.storyboard'))}
      {media.length > 0 && <optgroup label="媒体生成与工作流">{profileOptions(media)}</optgroup>}
      {videos.length > 0 && <optgroup label="视频生成">{profileOptions(videos)}</optgroup>}
    </>
  )
}

function ProfileSelect({
  testId,
  label,
  value,
  profiles,
  disabled,
  onChange,
}: {
  testId: string
  label: string
  value: string | null
  profiles: readonly ScriptModelProfile[]
  disabled: boolean
  onChange: (value: string | null) => void
}) {
  return (
    <label className={styles.field}>
      <span className={styles.label}>{label}</span>
      <select
        className={styles.select}
        data-testid={testId}
        value={value ?? ''}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value === '' ? null : event.target.value)}
      >
        <option value="">请选择模型配置</option>
        {value && !profiles.some((p) => p.profileKey === value) && (
          <option disabled value={value}>
            {value}（不可用或重名）
          </option>
        )}
        <ProfileGroups profiles={profiles} />
      </select>
    </label>
  )
}

function StoryboardToggle({
  settings,
  storyboardProfiles,
  videoProfiles,
  onSettings,
}: {
  settings: ScriptVideoDraft['settings']
  storyboardProfiles: readonly ScriptModelProfile[]
  videoProfiles: readonly ScriptModelProfile[]
  onSettings: (changes: Partial<ScriptVideoDraft['settings']>) => void
}) {
  return (
    <div className={detailStyles.toggleGrid}>
      <label className={detailStyles.checkboxRow}>
        <input
          type="checkbox"
          data-testid="script-video-ai-storyboard"
          checked={settings.aiStoryboard}
          onChange={(event) => {
            const aiStoryboard = event.target.checked
            onSettings({
              aiStoryboard,
              storyboardProfileKey: nextProfileKey(
                aiStoryboard,
                settings.storyboardProfileKey,
                storyboardProfiles,
              ),
            })
          }}
        />
        <span>AI 分镜（按条生成拍摄提示词）</span>
      </label>
      <label className={detailStyles.checkboxRow}>
        <input
          type="checkbox"
          data-testid="script-video-auto-generate"
          checked={settings.autoGenerate}
          onChange={(event) => {
            const autoGenerate = event.target.checked
            onSettings({
              autoGenerate,
              videoProfileKey: nextProfileKey(autoGenerate, settings.videoProfileKey, videoProfiles),
            })
          }}
        />
        <span>自动生成视频</span>
      </label>
    </div>
  )
}

function workflowLabel(value: ScriptVideoDraft['settings']['videoWorkflowRef']) {
  return typeof value === 'string' ? value : value && value.key + ' · ' + value.version
}

function workflowIndex(
  options: NonNullable<ScriptModelProfile['workflowOptions']>,
  value: ScriptVideoDraft['settings']['videoWorkflowRef'],
) {
  if (!value || typeof value === 'string') return -1
  return options.findIndex((item) => item.key === value.key && item.version === value.version)
}

function workflowSelection(
  profile: ScriptModelProfile | undefined,
  value: ScriptVideoDraft['settings']['videoWorkflowRef'],
) {
  const options = profile?.workflowOptions ?? []
  const required = profile?.workflowOnly
  if (!options.length && !value && !required) return null
  const selected = workflowIndex(options, value)
  const missing = value !== null && selected < 0
  const label = workflowLabel(value)
  return { options, required, selected, missing, label }
}

export function videoSetup(settings: ScriptVideoDraft['settings'], profiles: readonly ScriptModelProfile[]) {
  if (!settings.autoGenerate) return { notice: '自动生成未开启。', ready: true }
  const profile = profiles.find((item) => item.profileKey === settings.videoProfileKey)
  if (!profile) return { notice: '请选择可用且配置标识唯一的视频模型，或关闭自动生成。', ready: false }
  const workflow = workflowSelection(profile, settings.videoWorkflowRef)
  if (workflow?.missing || (workflow?.required && workflow.selected < 0))
    return { notice: '请核对视频工作流版本。', ready: false }
  if (!supportsQuality(profile, settings.videoQuality))
    return { notice: '当前模型不支持所选清晰度，请重新选择。', ready: false }
  const action = settings.videoWorkflowRef
    ? '保存后将调用工作流，可能产生费用。'
    : '保存后请在生成任务中逐段核价确认。'
  return { notice: profileLabel(profile) + ' · ' + action, ready: true }
}

function WorkflowSelect({
  profile,
  value,
  onChange,
}: {
  profile: ScriptModelProfile | undefined
  value: ScriptVideoDraft['settings']['videoWorkflowRef']
  onChange: (ref: ScriptVideoDraft['settings']['videoWorkflowRef']) => void
}) {
  const selection = workflowSelection(profile, value)
  if (!selection) return null
  const { options, required, selected, missing, label } = selection
  return (
    <label className={styles.field}>
      <span className={styles.label}>视频工作流版本</span>
      <select
        className={styles.select}
        value={missing ? 'missing' : String(selected)}
        onChange={(event) => onChange(options[Number(event.target.value)] ?? null)}
      >
        <option value="-1">{required ? '请选择工作流版本' : '使用普通视频模型'}</option>
        {missing && (
          <option disabled value="missing">
            {label}（不可用）
          </option>
        )}
        {options.map((item, index) => (
          <option value={index} key={item.key + '@' + item.version}>
            {workflowLabel(item)}
          </option>
        ))}
      </select>
    </label>
  )
}

type ModelFieldsProps = {
  settings: ScriptVideoDraft['settings']
  storyboardProfiles: readonly ScriptModelProfile[]
  videoProfiles: readonly ScriptModelProfile[]
  disabled: boolean
  onSettings: (changes: Partial<ScriptVideoDraft['settings']>) => void
  onQuality: (quality: ScriptVideoQuality) => void
}

function ModelAndQualityFields({
  settings,
  storyboardProfiles,
  videoProfiles,
  disabled,
  onSettings,
  onQuality,
}: ModelFieldsProps) {
  const selected = videoProfiles.find((item) => item.profileKey === settings.videoProfileKey)
  return (
    <div className={detailStyles.formGrid}>
      <ProfileSelect
        testId="script-video-storyboard-profile"
        label="AI 分镜模型配置"
        value={settings.storyboardProfileKey}
        profiles={storyboardProfiles}
        disabled={disabled}
        onChange={(storyboardProfileKey) => onSettings({ storyboardProfileKey })}
      />
      <ProfileSelect
        testId="script-video-video-profile"
        label="视频生成模型配置"
        value={settings.videoProfileKey}
        profiles={videoProfiles}
        disabled={disabled}
        onChange={(videoProfileKey) => onSettings({ videoProfileKey })}
      />
      <WorkflowSelect
        profile={selected}
        value={settings.videoWorkflowRef}
        onChange={(videoWorkflowRef) => onSettings({ videoWorkflowRef })}
      />
      <label className={styles.field}>
        <span className={styles.label}>视频清晰度</span>
        <select
          className={styles.select}
          data-testid="script-video-quality"
          value={settings.videoQuality}
          onChange={(event) => onQuality(event.target.value as ScriptVideoQuality)}
        >
          {SCRIPT_VIDEO_QUALITIES.map((quality) => (
            <option key={quality} value={quality} disabled={!supportsQuality(selected, quality)}>
              {quality}
            </option>
          ))}
        </select>
      </label>
      <label className={detailStyles.checkboxRow}>
        <input
          type="checkbox"
          data-testid="script-video-generate-audio"
          checked={settings.videoGenerateAudio}
          onChange={(event) => onSettings({ videoGenerateAudio: event.target.checked })}
        />
        <span>视频生成同期声</span>
      </label>
    </div>
  )
}

export function CopySettingsFields({
  draft,
  storyboardProfiles,
  videoProfiles,
  disabled,
  onSettings,
  onQuality,
}: {
  draft: ScriptVideoDraft
  storyboardProfiles: readonly ScriptModelProfile[]
  videoProfiles: readonly ScriptModelProfile[]
  disabled: boolean
  onSettings: (changes: Partial<ScriptVideoDraft['settings']>) => void
  onQuality: (quality: ScriptVideoQuality) => void
}) {
  const settings = draft.settings
  return (
    <fieldset className={detailStyles.settings} data-testid="script-video-settings" disabled={disabled}>
      <legend>模型与输出</legend>
      <label className={styles.field}>
        <span className={styles.label}>拍摄要求</span>
        <textarea
          className={styles.textarea}
          data-testid="script-video-shooting-requirements"
          rows={3}
          value={settings.shootingRequirements}
          onChange={(event) => onSettings({ shootingRequirements: event.target.value })}
        />
      </label>
      <StoryboardToggle
        settings={settings}
        storyboardProfiles={storyboardProfiles}
        videoProfiles={videoProfiles}
        onSettings={onSettings}
      />
      <ModelAndQualityFields
        settings={settings}
        storyboardProfiles={storyboardProfiles}
        videoProfiles={videoProfiles}
        disabled={disabled}
        onSettings={onSettings}
        onQuality={onQuality}
      />
    </fieldset>
  )
}
