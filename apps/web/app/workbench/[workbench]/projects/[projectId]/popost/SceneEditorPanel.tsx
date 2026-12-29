'use client'

import { useState } from 'react'
import { ImportProject } from './ImportProject.tsx'
import { SceneProof } from './SceneProof.tsx'
import { DubFields, DubUpload, type useDubOptions } from '../../../../../ic-015/remake/DubFields.tsx'
import { defaultDub } from '../../../../../../lib/ic-dub.ts'
import { shortDigest } from '../../../../../../lib/popost-model.ts'
import type { PopostSpec, PopostVersionSummary } from '../../../../../../lib/popost-types.ts'
import { SceneAssets } from './SceneAssets.tsx'
import { SceneFields } from './SceneFields.tsx'
import { SpecFields } from './SpecFields.tsx'
import { VoiceFields } from './VoiceFields.tsx'
import type { PopostWorkspaceController } from './use-popost-workspace.ts'
import styles from './popost.module.css'

function EditorHead({
  controller,
  workspace,
  onLoad,
}: {
  controller: PopostWorkspaceController
  workspace: string
  onLoad: () => void
}) {
  const latestVersion = controller.state.detail?.project.latestVersion
  return (
    <div className={styles.panelHead}>
      <div>
        <h2>分镜编辑</h2>
      </div>
      <ImportProject workspace={workspace} controller={controller} onLoad={onLoad} />
      <span className={styles.badgeMuted}>{latestVersion ? 'v' + latestVersion : '未保存'}</span>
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
      <span className={styles.small}>
        共 {totalSeconds.toFixed(1)} 秒{spec.dub ? '（与参考片等长）' : '（旁白可能延长）'}
      </span>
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
  select,
  active,
  controller,
  spec,
  disabled,
}: {
  controller: PopostWorkspaceController
  spec: PopostSpec
  disabled: boolean
  select: (index: number) => void
  active: number
}) {
  return (
    <div className={styles.sceneList}>
      {spec.scenes.map((scene, index) => (
        <SceneFields
          key={index}
          active={index === active}
          select={() => select(index)}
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

type EditorProps = {
  controller: PopostWorkspaceController
  scope: { workspaceId: string; projectId: string }
  options: ReturnType<typeof useDubOptions>
  dubDraft: Parameters<typeof useDubOptions>[1]
  onBusy: (v: boolean) => void
}

type DubProps = EditorProps & { disabled: boolean; badReference: boolean }
function ReferenceFields({
  controller,
  scope,
  onBusy,
  disabled,
  badReference,
  dub,
}: DubProps & { dub: NonNullable<PopostSpec['dub']> }) {
  return (
    <>
      {' '}
      <div className={styles.fieldGrid}>
        <label className={styles.field}>
          参考片版本 ID
          <input
            value={dub.sourceVersionId}
            disabled={disabled}
            onChange={(e) => controller.actions.updateDub({ ...dub, sourceVersionId: e.target.value.trim() })}
          />
        </label>
        <DubUpload
          scope={scope}
          reference
          label="上传参考片"
          onBusy={onBusy}
          disabled={disabled}
          onChange={(id) => controller.actions.updateDub({ ...dub, sourceVersionId: id })}
        />
      </div>
      {badReference && <p className={styles.errorLine}>请上传与分镜总时长一致的参考片，或填写素材版本。</p>}
    </>
  )
}

function VideoDub(props: DubProps) {
  const { controller, scope, options, dubDraft, onBusy, disabled } = props
  const spec = controller.state.draft.spec
  const dub = spec.dub
  return (
    <div data-testid="popost-dub" className={styles.dub}>
      <label className={styles.checkbox}>
        <input
          type="checkbox"
          checked={!!dub}
          disabled={disabled}
          onChange={(e) =>
            controller.actions.updateDub(
              e.target.checked ? { ...defaultDub(), volume: 100, sourceVersionId: '' } : undefined,
            )
          }
        />
        按参考片换配音
      </label>
      {dub && dubDraft && (
        <>
          <ReferenceFields {...props} dub={dub} />
          <DubFields
            options={options}
            draft={dubDraft}
            disabled={disabled}
            hasAudio
            onChange={(p) => {
              if (p.voice) controller.actions.updateVoice(p.voice)
              else controller.actions.updateDub({ ...dub, ...p.dub, volume: p.volume ?? dub.volume })
            }}
          />
          <div className={styles.fieldGrid}>
            {spec.scenes.map((scene, index) => (
              <DubUpload
                key={index}
                scope={scope}
                label={
                  '第 ' + (index + 1) + ' 镜实录' + (scene.audioVersionId ? ' · ' + scene.audioVersionId : '')
                }
                onBusy={onBusy}
                disabled={disabled}
                onChange={(id) => controller.actions.updateScene(index, { audioVersionId: id })}
              />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function invalidReference(dub: PopostSpec['dub']) {
  return !!dub && !/^[\w.:-]{1,128}$/u.test(dub.sourceVersionId)
}

export function SceneEditorPanel(props: EditorProps) {
  const { controller, options } = props
  const state = controller.state
  const disabled = state.busy || !controller.canWrite
  const spec = state.draft.spec
  const dub = spec.dub
  const badReference = invalidReference(dub)
  const [selected, select] = useState(0)
  const active = Math.min(selected, spec.scenes.length - 1)
  return (
    <section className={styles.panel} data-testid="popost-editor-panel">
      <SceneProof spec={spec} index={active} select={select} />
      <div className={styles.edit}>
        <EditorHead controller={controller} workspace={props.scope.workspaceId} onLoad={() => select(0)} />
        <EditorNameField controller={controller} disabled={disabled} />
        <EditorActions
          controller={controller}
          disabled={disabled || badReference || options.issues.length > 0}
        />
        <SceneToolbar controller={controller} spec={spec} disabled={disabled} />
        <SceneAssets scope={props.scope}>
          <SceneList
            active={active}
            select={select}
            controller={controller}
            spec={spec}
            disabled={disabled}
          />
        </SceneAssets>
        <SpecFields controller={controller} disabled={disabled} />
        {spec.format === 'video' && <VideoDub {...props} disabled={disabled} badReference={badReference} />}
        {!dub && (
          <VoiceFields
            toggle={controller.actions.toggleNarration}
            voice={spec.voice}
            disabled={disabled}
            onChange={(patch) => controller.actions.updateVoice(patch)}
          />
        )}
      </div>
      <div className={styles.save}>
        {state.detail ? (
          <details>
            <summary>版本记录</summary>
            <VersionHistory
              versions={state.detail.versions}
              currentVersion={state.detail.project.latestVersion ?? 0}
            />
          </details>
        ) : null}
        <p className={styles.small} data-testid="popost-draft-sample-hint">
          旁白授权：
          {spec.voice.enabled ? '已开启，无上传配音的镜头按授权音色合成' : '未开启，无上传配音的镜头静音'}
        </p>
      </div>
    </section>
  )
}
