'use client'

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
  if (videos.length === 0) {
    return (
      <p className={styles.warning} data-testid="editor-no-video-assets">
        项目中没有可用的视频素材，请先在素材库上传视频后再初始化时间线。
      </p>
    )
  }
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
  assets,
  busy,
  onInitialize,
}: {
  assets: readonly EditorAssetOption[]
  busy: boolean
  onInitialize: (form: InitEditorForm, source: { id: string; versionId: string }) => Promise<boolean>
}) {
  const init = useEditorInitForm(assets)
  const submit = () => {
    if (!init.source) return
    void onInitialize(init.form, { id: init.source.id, versionId: init.source.versionId })
  }
  return (
    <section className={styles.panel} data-testid="editor-setup-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>CY · 工程剪辑</p>
          <h2>初始化版本化时间线</h2>
          <p className={styles.note}>
            选择项目源视频，设定画幅、帧率、总帧数与初始字幕；生成不可覆盖的初版修订 0 并保留原音轨。
          </p>
        </div>
        <span className={styles.badge}>初版</span>
      </div>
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
        <span className={styles.hint}>原音轨始终保留并绑定源视频版本。</span>
      </div>
    </section>
  )
}
