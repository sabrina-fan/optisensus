'use client'

import { shortDigest } from '../../../../../../lib/popost-model.ts'
import type { PopostSpec, PopostVersionSummary } from '../../../../../../lib/popost-types.ts'
import { SceneFields } from './SceneFields.tsx'
import { SpecFields } from './SpecFields.tsx'
import { VoiceFields } from './VoiceFields.tsx'
import type { PopostWorkspaceController } from './use-popost-workspace.ts'
import styles from './popost.module.css'

function EditorHead({ latestVersion }: { latestVersion: number | undefined }) {
  return (
    <div className={styles.panelHead}>
      <div>
        <p className={styles.eyebrow}>场景编排与旁白授权</p>
        <h2>场景工程编辑</h2>
        <p className={styles.small}>
          为每个镜头填写标题、正文、旁白与素材版本；有上传配音的镜头保留原音轨，无配音镜头在开启旁白时按授权音色合成。
        </p>
      </div>
      <span className={styles.badgeMuted}>当前 v{latestVersion ?? '—'}</span>
    </div>
  )
}

function EditorNameField({
  controller,
  disabled,
}: {
  controller: PopostWorkspaceController
  disabled: boolean
}) {
  return (
    <div className={styles.fieldGrid}>
      <label className={styles.fieldWide}>
        <span>工程名称</span>
        <input
          data-testid="popost-name-input"
          value={controller.state.draft.name}
          disabled={disabled}
          onChange={(event) => controller.actions.renameProject(event.target.value)}
        />
      </label>
    </div>
  )
}

function SceneToolbar({
  controller,
  spec,
  disabled,
}: {
  controller: PopostWorkspaceController
  spec: PopostSpec
  disabled: boolean
}) {
  const totalSeconds = spec.scenes.reduce((sum, scene) => sum + scene.seconds, 0)
  return (
    <div className={styles.sceneToolbar}>
      <strong>镜头列表 · {spec.scenes.length} 镜</strong>
      <span className={styles.small}>基础时长合计 {totalSeconds.toFixed(1)} 秒（自动旁白会按语速延长）</span>
      <button
        type="button"
        className={styles.smallButton}
        data-testid="popost-add-scene-button"
        disabled={disabled || spec.scenes.length >= 12}
        onClick={() => controller.actions.addScene()}
      >
        添加镜头
      </button>
    </div>
  )
}

function SceneList({
  controller,
  spec,
  disabled,
}: {
  controller: PopostWorkspaceController
  spec: PopostSpec
  disabled: boolean
}) {
  return (
    <div className={styles.sceneList}>
      {spec.scenes.map((scene, index) => (
        <SceneFields
          key={index}
          scene={scene}
          index={index}
          disabled={disabled}
          canRemove={spec.scenes.length > 1}
          onChange={(patch) => controller.actions.updateScene(index, patch)}
          onRemove={() => controller.actions.removeScene(index)}
        />
      ))}
    </div>
  )
}

function EditorActions({
  controller,
  disabled,
}: {
  controller: PopostWorkspaceController
  disabled: boolean
}) {
  const state = controller.state
  return (
    <div className={styles.buttonRow}>
      <button
        type="button"
        className={styles.button}
        data-testid="popost-create-button"
        disabled={disabled}
        onClick={() => void controller.actions.createProject()}
      >
        以当前编排创建工程
      </button>
      <button
        type="button"
        className={styles.buttonSecondary}
        data-testid="popost-save-button"
        disabled={disabled || !state.detail}
        onClick={() => void controller.actions.saveProject()}
      >
        保存为新版本
      </button>
      <button
        type="button"
        className={styles.buttonGhost}
        data-testid="popost-refresh-button"
        disabled={state.busy || !state.detail}
        onClick={() => void controller.actions.refreshDetail()}
      >
        刷新工程
      </button>
    </div>
  )
}

function VersionHistory({
  versions,
  currentVersion,
}: {
  versions: readonly PopostVersionSummary[]
  currentVersion: number
}) {
  return (
    <div className={styles.versionList} data-testid="popost-version-list">
      {versions.map((entry) => (
        <span
          key={entry.version}
          className={entry.version === currentVersion ? styles.versionCurrent : styles.versionItem}
          data-testid="popost-version-item"
          data-version={entry.version}
          data-current={String(entry.version === currentVersion)}
          data-snapshot-digest={entry.snapshotDigest}
        >
          v{entry.version} · 快照 {shortDigest(entry.snapshotDigest, 12)}
        </span>
      ))}
    </div>
  )
}

export function SceneEditorPanel({ controller }: { controller: PopostWorkspaceController }) {
  const state = controller.state
  const disabled = state.busy || !controller.canWrite
  const spec = state.draft.spec
  const currentVersion = state.detail?.project.latestVersion ?? 0
  return (
    <section className={styles.panel} data-testid="popost-editor-panel">
      <EditorHead latestVersion={state.detail?.project.latestVersion} />
      <EditorNameField controller={controller} disabled={disabled} />
      <SpecFields controller={controller} disabled={disabled} />
      <VoiceFields
        voice={spec.voice}
        disabled={disabled}
        onChange={(patch) => controller.actions.updateVoice(patch)}
      />
      <SceneToolbar controller={controller} spec={spec} disabled={disabled} />
      <SceneList controller={controller} spec={spec} disabled={disabled} />
      <EditorActions controller={controller} disabled={disabled} />
      {state.detail ? (
        <VersionHistory versions={state.detail.versions} currentVersion={currentVersion} />
      ) : null}
      <p className={styles.small} data-testid="popost-draft-sample-hint">
        旁白授权：
        {spec.voice.enabled ? '已开启，无上传配音的镜头按授权音色合成' : '未开启，无上传配音的镜头静音'}
      </p>
    </section>
  )
}
