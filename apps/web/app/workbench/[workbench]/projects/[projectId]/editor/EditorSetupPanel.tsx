'use client'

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

export function EditorSetupPanel({
  library,
  assetsBase,
  assets,
  busy,
  onInitialize,
}: {
  library: string
  assetsBase: string
  assets: readonly EditorAssetOption[]
  busy: boolean
  onInitialize: (form: InitEditorForm, source: { id: string; versionId: string }) => Promise<boolean>
}) {
  const init = useEditorInitForm(assets)
  const submit = () => {
    if (!init.source) return
    void onInitialize(init.form, { id: init.source.id, versionId: init.source.versionId })
  }
  if (!init.source) return <EmptyProject library={library} />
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

function EmptyProject({ library }: { library: string }) {
  return (
    <section data-testid="editor-setup-panel" className={room.empty}>
      <h2>添加第一段视频</h2>
      <p data-testid="editor-no-video-assets">项目中没有可用的视频素材。上传后即可创建时间线。</p>
      <a className="os-button os-button--primary" href={library}>
        前往素材库
      </a>
    </section>
  )
}
