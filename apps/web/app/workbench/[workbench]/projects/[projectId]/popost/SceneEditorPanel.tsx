'use client'

import { WorkspaceLayout } from '../../../../layouts/WorkspaceLayout.tsx'
import { VideoDub, type EditorProps } from './VideoDub.tsx'
import { SceneMoves, SceneScript } from './SceneScript.tsx'
import { SceneNavigator } from './SceneNavigator.tsx'
import { useState, useRef, useLayoutEffect, useCallback } from 'react'
import { ImportProject } from './ImportProject.tsx'
import { SceneProof } from './SceneProof.tsx'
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
        <h2>{controller.canWrite ? '分镜编辑' : '分镜详情'}</h2>
      </div>
      <ImportProject workspace={workspace} controller={controller} onLoad={onLoad} />
      <a href="#popost-projects">最近工程</a>
      <span className={styles.badgeMuted}>
        {latestVersion ? 'v' + latestVersion : controller.canWrite ? '未保存' : '只读'}
      </span>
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

function useSceneList(active: number) {
  const list = useRef<HTMLDivElement>(null)
  const revealActive = useCallback(
    (resized = false) => {
      const container = list.current
      const item = container?.children[active]
      if (!container || !item) return
      const field = document.activeElement
      const editing = field && item.contains(field)
      if (editing && !resized) return
      // 换栏只滚动列表。编辑下方字段时给当前焦点留出空间。
      const top = item.getBoundingClientRect().top
      const bottom = editing ? field.getBoundingClientRect().bottom : top
      container.scrollTop +=
        Math.max(top, bottom - container.clientHeight + 6) - container.getBoundingClientRect().top
    },
    [active],
  )
  useLayoutEffect(() => {
    const container = list.current
    if (!container) return
    revealActive()
    let width = container.clientWidth
    const observer = new ResizeObserver(() => {
      if (width === container.clientWidth) return
      width = container.clientWidth
      revealActive(true)
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [revealActive])
  return { list, revealActive }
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
  const { list, revealActive } = useSceneList(active)
  function navigate(index: number) {
    if (index === active) revealActive()
    else select(index)
  }
  return (
    <>
      <div className={styles.sceneNavigation}>
        <SceneNavigator scenes={spec.scenes} active={active} select={navigate} />
        <SceneMoves active={active} select={select} controller={controller} disabled={disabled} />
      </div>
      <div ref={list} className={styles.sceneList}>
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
    </>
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

function invalidReference(dub: PopostSpec['dub']) {
  return !!dub && !/^[\w.:-]{1,128}$/u.test(dub.sourceVersionId)
}

function isReadOnlyExample({ canWrite, state }: PopostWorkspaceController) {
  return !canWrite && !state.detail && !state.transfer
}

function SceneSummary({ controller }: { controller: PopostWorkspaceController }) {
  const { state } = controller
  const { spec } = state.draft
  return (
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
  )
}

function SceneTools({
  active,
  select,
  ...props
}: EditorProps & { active: number; select: (index: number) => void }) {
  const { controller, options } = props
  const state = controller.state
  const disabled = state.busy || !controller.canWrite
  const spec = state.draft.spec
  const dub = spec.dub
  const badReference = invalidReference(dub)
  return (
    <>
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
        <SceneScript
          key={state.detail?.project.popostId}
          select={select}
          controller={controller}
          disabled={disabled}
        />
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
      <SceneSummary controller={controller} />
    </>
  )
}

export function SceneEditorPanel(props: EditorProps) {
  const { controller } = props
  const spec = controller.state.draft.spec
  const [selected, select] = useState(0)
  const active = Math.min(selected, spec.scenes.length - 1)
  const tools = {
    label: '场景编辑工具',
    placement: 'after' as const,
    children: <SceneTools {...props} select={select} active={active} />,
  }
  return (
    <section className={styles.editor} data-testid="popost-editor-panel">
      <WorkspaceLayout variant="editor" label="当前场景" tools={tools}>
        <SceneProof example={isReadOnlyExample(controller)} spec={spec} index={active} select={select} />
      </WorkspaceLayout>
    </section>
  )
}
