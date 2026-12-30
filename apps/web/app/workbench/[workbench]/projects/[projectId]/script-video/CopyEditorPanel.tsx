'use client'

import { StopStoryboard } from './StopStoryboard.tsx'
import { shortDigest } from '../../../../../../lib/script-video-model.ts'
import type { ScriptCopyDetail, ScriptGraph } from '../../../../../../lib/script-video-types.ts'
import type { ScriptVideoDraft } from '../../../../../../lib/script-video-model.ts'
import { CopySettingsFields, videoSetup } from './CopySettingsFields.tsx'
import { GraphPreview } from './GraphPreview.tsx'
import { RowSettingsEditor } from './RowSettingsEditor.tsx'
import type { ScriptVideoWorkspaceController } from './use-script-video-workspace.ts'
import styles from './script-video.module.css'

function VersionHistory({
  detail,
  busy,
  onRefresh,
}: {
  detail: ScriptCopyDetail
  busy: boolean
  onRefresh: () => void
}) {
  return (
    <div className={styles.detailHead}>
      <div>
        <h2>{detail.copy.name}</h2>
        <p className={styles.small}>
          个人副本 · 当前版本{' '}
          <strong
            data-testid="script-video-version"
            data-version={detail.copy.latestVersion}
            data-snapshot-digest={detail.version.snapshotDigest}
          >
            v{detail.copy.latestVersion}
          </strong>{' '}
        </p>
        <details>
          <summary>版本记录</summary>
          <p className={styles.small}>
            快照 {shortDigest(detail.version.snapshotDigest, 16)}
            {detail.copy.sourceExampleId ? ` · 来源示例 ${detail.copy.sourceExampleId}` : ''}
          </p>
          <ul className={styles.versionList} data-testid="script-video-versions">
            {detail.versions.map((version) => (
              <li
                key={version.version}
                className={
                  version.version === detail.copy.latestVersion ? styles.versionCurrent : styles.versionItem
                }
                data-testid="script-video-version-item"
                data-version={version.version}
                data-current={String(version.version === detail.copy.latestVersion)}
              >
                v{version.version} · {shortDigest(version.snapshotDigest, 10)}
              </li>
            ))}
          </ul>
        </details>
      </div>
      <button
        type="button"
        className={styles.buttonSecondary}
        data-testid="script-video-refresh-button"
        disabled={busy}
        onClick={onRefresh}
      >
        刷新副本
      </button>
    </div>
  )
}

function DraftTextFields({
  draft,
  disabled,
  onName,
  onScripts,
}: {
  draft: ScriptVideoDraft
  disabled: boolean
  onName: (name: string) => void
  onScripts: (scriptsText: string) => void
}) {
  return (
    <>
      <label className={styles.field}>
        <span className={styles.label}>副本名称</span>
        <input
          className={styles.input}
          data-testid="script-video-name-input"
          value={draft.name}
          maxLength={60}
          disabled={disabled}
          onChange={(event) => onName(event.target.value)}
        />
      </label>
      <label className={styles.field}>
        <span className={styles.label}>脚本原文案（修改后点击预览）</span>
        <textarea
          className={styles.textarea}
          data-testid="script-video-scripts-text"
          rows={7}
          value={draft.scriptsText}
          disabled={disabled}
          onChange={(event) => onScripts(event.target.value)}
        />
      </label>
    </>
  )
}

function DraftPreview({ graph, isDraft }: { graph: ScriptGraph | null; isDraft: boolean }) {
  if (!graph) {
    return (
      <div className={styles.emptyPreview} data-testid="script-video-preview-empty">
        尚未生成预览。修改文案后点击「预览脚本」查看节点与连线。
      </div>
    )
  }
  return (
    <>
      <p className={styles.small} data-testid="script-video-preview-source">
        {isDraft ? '未保存草稿预览' : '已保存版本预览'}
      </p>
      <GraphPreview graph={graph} testId="script-video-preview" title="节点与连线预览" />
    </>
  )
}

function EditorActions({
  busy,
  canWrite,
  onPreview,
  onSave,
}: {
  busy: boolean
  canWrite: boolean
  onPreview: () => void
  onSave: () => void
}) {
  return (
    <div className={styles.buttonRow}>
      <button
        type="button"
        className={styles.buttonSecondary}
        data-testid="script-video-preview-button"
        disabled={busy}
        onClick={onPreview}
      >
        预览脚本
      </button>
      <button
        type="button"
        className={styles.button}
        data-testid="script-video-save-button"
        disabled={busy || !canWrite}
        onClick={onSave}
      >
        保存为新版本
      </button>
    </div>
  )
}

function CopyEditorEmpty({ canWrite }: { canWrite: boolean }) {
  return (
    <p className={styles.note} data-testid="script-video-copy-detail-empty">
      {canWrite ? '另存或选择副本后，可编辑文案、查看任务和渲染视频。' : '只读模式下可查看示例文案与预览。'}
    </p>
  )
}

function CopyEditorFields({
  controller,
  draft,
  disabled,
}: {
  controller: ScriptVideoWorkspaceController
  draft: ScriptVideoDraft
  disabled: boolean
}) {
  return (
    <>
      <DraftTextFields
        draft={draft}
        disabled={disabled}
        onName={controller.setName}
        onScripts={controller.setScriptsText}
      />
      <details className={styles.options} open>
        <summary>拍摄与生成设置</summary>
        <CopySettingsFields
          draft={draft}
          storyboardProfiles={controller.state.storyboardProfiles}
          videoProfiles={controller.state.videoProfiles}
          disabled={disabled}
          onSettings={controller.setSettings}
          onQuality={controller.setQuality}
        />
      </details>
    </>
  )
}

function DraftRows({
  controller,
  disabled,
  draft,
}: {
  controller: ScriptVideoWorkspaceController
  disabled: boolean
  draft: ScriptVideoDraft
}) {
  return controller.state.previewGraph ? (
    <RowSettingsEditor
      rows={controller.state.previewGraph.rows}
      rowSettings={draft.rowSettings}
      disabled={disabled}
      onChange={controller.setRowSetting}
    />
  ) : (
    <p className={styles.note} data-testid="script-video-row-settings-empty">
      修改文案后点击「预览脚本」刷新逐条文案设置。
    </p>
  )
}

function CopyEditorBody({
  controller,
  canWrite,
  detail,
  draft,
}: {
  controller: ScriptVideoWorkspaceController
  canWrite: boolean
  detail: ScriptCopyDetail
  draft: ScriptVideoDraft
}) {
  const state = controller.state
  const busy = state.busy !== null
  const disabled = !canWrite || busy
  const video = videoSetup(draft.settings, state.videoProfiles)
  return (
    <section
      className={styles.panel}
      id="script-editor"
      tabIndex={-1}
      data-testid="script-video-copy-detail"
      data-copy-id={detail.copy.copyId}
      data-version={detail.copy.latestVersion}
    >
      <VersionHistory detail={detail} busy={busy} onRefresh={() => void controller.refreshCopy()} />
      <div className={styles.editorGrid}>
        <div className={styles.stack}>
          <CopyEditorFields controller={controller} draft={draft} disabled={disabled} />
          {canWrite && <StopStoryboard controller={controller} />}
          <p className={styles.note}>
            {draft.settings.aiStoryboard ? '保存后将调用分镜模型，可能产生费用。' : 'AI 分镜未开启。'}
            {video.notice}
          </p>
          <EditorActions
            busy={busy}
            canWrite={canWrite && video.ready}
            onPreview={() => void controller.preview()}
            onSave={() => void controller.save()}
          />
          <div className={styles.links}>
            <a href="#script-preview">查看预览</a>
            <a href="#script-tasks">生成任务</a>
            <a href="#script-renders">渲染与下载</a>
          </div>
          <DraftRows controller={controller} disabled={disabled} draft={draft} />
        </div>
        <div id="script-preview" tabIndex={-1} className={styles.stack}>
          <DraftPreview graph={state.previewGraph} isDraft={state.previewIsDraft} />
        </div>
      </div>
    </section>
  )
}

export function CopyEditorPanel({
  controller,
  canWrite,
}: {
  controller: ScriptVideoWorkspaceController
  canWrite: boolean
}) {
  const detail = controller.state.detail
  const draft = controller.state.draft
  if (!detail || !draft) return <CopyEditorEmpty canWrite={canWrite} />
  return <CopyEditorBody controller={controller} canWrite={canWrite} detail={detail} draft={draft} />
}
