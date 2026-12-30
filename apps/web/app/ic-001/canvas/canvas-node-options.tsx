import { VideoFrames, type FrameEditor } from './canvas-video-frames.tsx'
import { nodeDraft } from './canvas-node-plan.ts'
import type { CanvasProjectOption } from './canvas-archive-model.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import { videoChoices, type VideoOptions } from './canvas-node-request.ts'
import styles from './CanvasArchive.module.css'

type Settings = {
  profile: ModelCapability
  options: VideoOptions
  disabled: boolean
  change: (options: VideoOptions) => void
}

function display(value: string) {
  if (value === 'true' || value === 'draft') return '开启'
  if (value === 'false' || value === 'std') return '关闭'
  return value === '-1' ? '自动' : value
}

type VideoState = {
  kind: string
  draft: string
  profile: ModelCapability | undefined
  busy: boolean
  locked: boolean
  videoOptions: VideoOptions
  changeVideo: (options: VideoOptions) => void
}

export function VideoSettings({ state, ...props }: FrameEditor & { state: VideoState }) {
  if (state.kind !== 'video' || !state.profile) return null
  return (
    <>
      <VideoFrames
        {...props}
        profile={state.profile}
        disabled={props.disabled || state.busy}
        promptDirty={state.draft !== nodeDraft(props.node)}
      />
      <VideoFields
        profile={state.profile}
        options={state.videoOptions}
        disabled={state.locked}
        change={state.changeVideo}
      />
    </>
  )
}
function VideoFields({ profile, options, disabled, change }: Settings) {
  const fields = videoChoices(profile.parameters)
  if (!fields.length) return null
  return (
    <div className={styles.inlineControls}>
      {fields.map(({ key, label, values }) => (
        <label key={key}>
          {label}
          <select
            className={styles.select}
            disabled={disabled}
            value={options[key] ?? ''}
            onChange={(e) => change({ ...options, [key]: e.target.value })}
          >
            <option value="">沿用节点或档案</option>
            {values.map((value) => (
              <option key={value} value={value}>
                {display(value)}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  )
}

export function ProjectSelect({
  vision,
  projects,
  id,
  disabled,
  change,
}: {
  vision: boolean
  projects: readonly CanvasProjectOption[]
  id: string
  disabled: boolean
  change: (value: string) => void
}) {
  return (
    <label>
      {vision ? '图片授权项目' : '归档项目'}{' '}
      <select
        className={styles.select}
        disabled={disabled}
        value={id}
        onChange={(e) => change(e.target.value)}
      >
        <option value="">选择可写项目</option>
        {projects
          .filter((p) => p.canWrite)
          .map((p) => (
            <option value={p.id} key={p.id}>
              {p.name}
            </option>
          ))}
      </select>
    </label>
  )
}
