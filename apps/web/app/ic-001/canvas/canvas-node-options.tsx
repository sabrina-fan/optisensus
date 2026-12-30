import { ElementPanel } from './canvas-video-elements.tsx'
import { useState } from 'react'
import { ShotPanel } from './canvas-video-shots.tsx'
import { DraftPanel } from './canvas-video-draft.tsx'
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
  projectId: string
  kind: string
  draft: string
  profile: ModelCapability | undefined
  busy: boolean
  locked: boolean
  videoOptions: VideoOptions
  changeVideo: (options: VideoOptions) => void
}

export function VideoSettings({ state, ...props }: FrameEditor & { state: VideoState }) {
  const [editing, setEditing] = useState('')
  function editor(key: string) {
    return {
      ...props,
      disabled: props.disabled || state.busy || Boolean(editing && editing !== key),
      onDirty: (value: boolean) => {
        setEditing(value ? key : '')
        props.onDirty(value)
      },
    }
  }
  if (state.kind !== 'video' || !state.profile) return null
  return (
    <>
      <VideoFrames
        {...editor('frames')}
        profile={state.profile}
        promptDirty={state.draft !== nodeDraft(props.node)}
      />
      <ShotPanel
        {...editor('shots')}
        key={JSON.stringify([props.canvas.version, props.node.id, state.profile.profileKey])}
        profile={state.profile}
        projectId={state.projectId}
      />
      <ElementPanel
        {...editor('elements')}
        key={JSON.stringify([props.canvas.version, props.node.id, state.profile.profileKey, state.projectId])}
        profile={state.profile}
        projectId={state.projectId}
      />
      <DraftPanel
        key={JSON.stringify([
          props.workspaceId,
          state.projectId,
          state.profile.profileKey,
          state.profile.configVersion,
        ])}
        workspaceId={props.workspaceId}
        projectId={state.projectId}
        profile={state.profile}
        disabled={state.locked}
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

function ProjectSelect({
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

export function ModelSelect({
  state,
}: {
  state: {
    profile: ModelCapability | undefined
    projects: readonly CanvasProjectOption[]
    media: boolean
    profiles: ModelCapability[]
    selection: string
    projectId: string
    locked: boolean
    vision: boolean
    selectModel: (key: string) => void
    selectProject: (id: string) => void
  }
}) {
  const { projects, media, profiles, selection, projectId, locked, selectModel, selectProject } = state
  return (
    <div className={styles.inlineControls}>
      <label>
        模型档案{' '}
        <select
          className={styles.select}
          value={selection}
          disabled={locked}
          onChange={(e) => selectModel(e.target.value)}
        >
          <option value="">选择已授权模型</option>
          {profiles.map((p) => (
            <option key={p.profileKey} value={p.profileKey}>
              {p.displayName} · {p.modelId} v{p.configVersion}
            </option>
          ))}
        </select>
      </label>
      {state.profile?.provider === 'jimeng' && (
        <p>本机即梦单机通道，非高可用。供应商不支持撤销，提交后不可取消。</p>
      )}
      {media ? (
        <ProjectSelect
          vision={state.vision}
          projects={projects}
          id={projectId}
          disabled={locked}
          change={selectProject}
        />
      ) : null}
    </div>
  )
}
