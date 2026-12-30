'use client'

import { useState, useMemo } from 'react'
import type { EditorWorkspaceState } from './use-editor-workspace.ts'
import { AssetPicker } from '../../../../AssetPicker.tsx'
import type { PickedAsset } from '../../../../../../lib/asset-picker.ts'
import { AssetPicture } from '../../../../cy-start/AssetPicture.tsx'
import room from './room.module.css'
import type { EditorAssetOption } from '../../../../../../lib/editor-model.ts'
import type { InitEditorForm } from '../../../../../../lib/editor-types.ts'
import { EditorSubtitleList } from './EditorSubtitleList.tsx'
import { useEditorInitForm } from './use-editor-init-form.ts'
import styles from './editor.module.css'

function InitFields({
  form,
  busy,
  onChange,
}: {
  form: InitEditorForm
  busy: boolean
  onChange: (patch: Partial<InitEditorForm>) => void
}) {
  const fields = [
    ['width', '宽度（像素）', 'editor-init-width'],
    ['height', '高度（像素）', 'editor-init-height'],
    ['fps', '帧率', 'editor-init-fps'],
    ['frameCount', '总帧数', 'editor-init-frames'],
  ] as const
  return (
    <div className={styles.fieldGrid}>
      {fields.map(([key, label, testId]) => (
        <label key={key} className={styles.field}>
          {label}
          <input
            type="number"
            min={1}
            value={form[key]}
            disabled={busy}
            data-testid={testId}
            onChange={(event) => onChange({ [key]: Number(event.target.value) })}
          />
        </label>
      ))}
    </div>
  )
}

function SourceField({
  videos,
  sourceId,
  busy,
  onSelect,
}: {
  videos: ReturnType<typeof useEditorInitForm>['videos']
  sourceId: string
  busy: boolean
  onSelect: (id: string) => void
}) {
  return (
    <label className={styles.field}>
      源视频素材
      <select
        value={sourceId}
        disabled={busy}
        data-testid="editor-source-select"
        onChange={(event) => onSelect(event.target.value)}
      >
        {videos.map((asset) => (
          <option key={asset.id} value={asset.id}>
            {asset.name}（{asset.currentVersion.fileName}）
          </option>
        ))}
      </select>
    </label>
  )
}

type Selection = { workspaceId: string; projectId: string; remember: (asset: PickedAsset) => void }
type Setup = Selection & {
  library: string
  assetsBase: string
  assets: readonly EditorAssetOption[]
  busy: boolean
  onInitialize: (form: InitEditorForm, source: { id: string; versionId: string }) => Promise<boolean>
}
export function EditorSetupPanel(props: Setup) {
  const { assets, onInitialize, library, assetsBase, busy } = props

  const init = useEditorInitForm(assets)
  const submit = () => {
    if (!init.source) return
    void onInitialize(init.form, { id: init.source.id, versionId: init.source.versionId })
  }
  const picker = <SourcePicker {...props} select={init.setSourceId} />
  if (!init.source) return <EmptyProject library={library} picker={picker} />
  return (
    <section className={room.setup} data-testid="editor-setup-panel">
      <div className={room.source}>
        <AssetPicture
          base={assetsBase}
          assetId={init.source.id}
          versionId={init.source.versionId}
          kind="video"
          name={init.source.name}
        />
      </div>
      <div className={room.settings}>
        <h2>新建时间线</h2>
        {picker}
        <SourceField videos={init.videos} sourceId={init.sourceId} busy={busy} onSelect={init.setSourceId} />
        <InitFields form={init.form} busy={busy} onChange={init.patch} />
        <EditorSubtitleList
          rows={init.form.subtitles}
          prefix="editor-init-subtitle"
          busy={busy}
          addLabel="新增初始字幕"
          onAdd={init.addSubtitle}
          onChange={init.changeSubtitle}
          onRemove={init.removeSubtitle}
        />
        <div className={styles.actions}>
          <button
            type="button"
            className="os-button os-button--primary"
            disabled={busy || init.source === undefined}
            data-testid="editor-init-submit"
            onClick={submit}
          >
            {busy ? '初始化中…' : '初始化版本 0'}
          </button>
          <span className={styles.hint}>保留源视频原音轨。</span>
        </div>
      </div>
    </section>
  )
}

function EmptyProject({ library, picker }: { library: string; picker: React.ReactNode }) {
  return (
    <section data-testid="editor-setup-panel" className={room.empty}>
      <h2>添加第一段视频</h2>
      <p data-testid="editor-no-video-assets">项目中没有可用的视频素材。上传后即可创建时间线。</p>
      {picker}
      <a className="os-button os-button--primary" href={library}>
        前往素材库
      </a>
    </section>
  )
}

function SourcePicker({
  workspaceId,
  projectId,
  remember,
  busy,
  select,
}: Selection & { busy: boolean; select: (id: string) => void }) {
  return (
    <AssetPicker
      workbench="cy"
      workspaceId={workspaceId}
      projectId={projectId}
      canWrite
      disabled={busy}
      onPick={(asset) => {
        remember(asset)
        select(asset.assetId)
      }}
    />
  )
}
function video(asset: PickedAsset): EditorAssetOption {
  return {
    id: asset.assetId,
    name: asset.name,
    kind: 'video',
    currentVersion: asset.currentVersion,
    versionId: asset.version,
  }
}
export function usePickerOptions(options: EditorAssetOption[]) {
  const [picked, set] = useState<EditorAssetOption[]>([])
  const assetOptions = useMemo(
    () => [...options, ...picked.filter((p) => !options.some((a) => a.id === p.id))],
    [options, picked],
  )
  return {
    assetOptions,
    remember: (asset: PickedAsset) =>
      set((list) => [video(asset), ...list.filter((a) => a.id !== asset.assetId)]),
  }
}
export function ReplacementPicker({
  state,
  workspaceId,
  projectId,
  remember,
}: Selection & { state: EditorWorkspaceState }) {
  const latest = state.editor?.active
  if (!latest) return null
  const viewed = state.viewDetail ?? latest
  return (
    <AssetPicker
      workbench="cy"
      workspaceId={workspaceId}
      projectId={projectId}
      canWrite
      disabled={state.busy || viewed.revision !== (state.copyRevision ?? latest.revision)}
      onPick={(asset) => {
        remember(asset)
        const { fps, frameCount } = viewed.snapshot.source
        state.addReplacement(video(asset), fps, frameCount, 0, state.selectedLayer ?? state.layers[0])
      }}
    />
  )
}
