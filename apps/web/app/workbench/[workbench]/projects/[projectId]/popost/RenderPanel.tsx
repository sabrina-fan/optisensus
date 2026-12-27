'use client'

import { engineBadge, engineSummary, formatBytes, shortDigest } from '../../../../../../lib/popost-model.ts'
import type { PopostEngine, PopostEngineId, PopostRender } from '../../../../../../lib/popost-types.ts'
import type { PopostWorkspaceController } from './use-popost-workspace.ts'
import { ManifestPanel } from './ManifestPanel.tsx'
import { RenderList } from './RenderList.tsx'
import styles from './popost.module.css'

function engineReadyOf(engine: PopostEngine | null): boolean {
  return engine?.license.approved === true && engine.runtime.available === true
}

function EnginePicker({ controller }: { controller: PopostWorkspaceController }) {
  const state = controller.state
  const selected = state.engines.find((engine) => engine.engine === state.engine) ?? null
  const ready = engineReadyOf(selected)
  return (
    <div className={styles.enginePicker}>
      <label className={styles.field}>
        <span>渲染引擎</span>
        <select
          data-testid="popost-engine-select"
          value={state.engine}
          disabled={state.busy}
          onChange={(event) => controller.actions.selectEngine(event.target.value as PopostEngineId)}
        >
          {state.engines.map((engine) => (
            <option key={engine.engine} value={engine.engine}>
              {engine.label}
            </option>
          ))}
        </select>
      </label>
      {selected ? (
        <div
          className={ready ? styles.engineStatus : styles.engineStatusBlocked}
          data-testid="popost-engine-active-license"
          data-engine={selected.engine}
          data-approved={String(selected.license.approved)}
        >
          <strong>
            {engineBadge(selected)} · {selected.engine}
          </strong>
          <span className={styles.small}>{engineSummary(selected)}</span>
        </div>
      ) : null}
    </div>
  )
}

function RenderHeader({ version }: { version: number | null }) {
  return (
    <div className={styles.panelHead}>
      <div>
        <p className={styles.eyebrow}>预览、整片渲染与打包下载</p>
        <h2>场景预览与成片渲染</h2>
        <p className={styles.small}>
          预览与整片复用同一场景编排与授权旁白；整片输出 ZIP 包含 movie.mp4、页面图、项目 HTML/清单与
          manifest.json。
        </p>
      </div>
      <span className={styles.badgeMuted}>{version === null ? '未选择工程' : `当前 v${version}`}</span>
    </div>
  )
}

function RenderControls({
  controller,
  disabled,
  selectedEngine,
  engineReady,
}: {
  controller: PopostWorkspaceController
  disabled: boolean
  selectedEngine: PopostEngine | null
  engineReady: boolean
}) {
  return (
    <>
      <div className={styles.renderControls}>
        <EnginePicker controller={controller} />
        <div className={styles.buttonRow}>
          <button
            type="button"
            className={styles.buttonSecondary}
            data-testid="popost-preview-button"
            disabled={disabled}
            onClick={() => void controller.actions.createPreview()}
          >
            生成预览
          </button>
          <button
            type="button"
            className={styles.button}
            data-testid="popost-render-button"
            disabled={disabled}
            onClick={() => void controller.actions.createRender()}
          >
            渲染整片并打包
          </button>
        </div>
      </div>
      {selectedEngine && !engineReady ? (
        <p className={styles.errorLine} data-testid="popost-engine-blocked-note">
          当前引擎未获许可放行，预览与整片渲染均已阻断，不会产出错误成片。
        </p>
      ) : null}
    </>
  )
}

function PreviewArea({ controller }: { controller: PopostWorkspaceController }) {
  const state = controller.state
  return (
    <div className={styles.previewArea} data-testid="popost-preview-area">
      {state.previewUrl ? (
        <img
          className={styles.previewImage}
          data-testid="popost-preview-image"
          src={state.previewUrl}
          alt="场景预览图"
        />
      ) : (
        <div className={styles.previewEmpty} data-testid="popost-preview-empty">
          <strong>暂无预览画面</strong>
          <span className={styles.small}>
            点击「生成预览」渲染联系表，核对中文、镜头、时长与引擎许可后，再渲染整片并打包。
          </span>
        </div>
      )}
      {state.previewRenderId ? (
        <p className={styles.small} data-testid="popost-preview-meta">
          当前预览记录：{state.previewRenderId}
        </p>
      ) : null}
    </div>
  )
}

function ActionStatus({ controller }: { controller: PopostWorkspaceController }) {
  const action = controller.state.action
  if (action.state === 'idle') return null
  return (
    <div
      className={action.state === 'failed' ? styles.statusFailed : styles.statusBar}
      data-testid="popost-action-status"
      data-state={action.state}
      data-label={action.label}
      data-code={action.code ?? ''}
      role="status"
    >
      <strong>{action.label}</strong>
      <span>{action.message}</span>
    </div>
  )
}

function GrantPanel({ controller }: { controller: PopostWorkspaceController }) {
  const grantState = controller.state.grant
  if (!grantState) return null
  const grant = grantState.grant
  return (
    <div className={styles.grantPanel} data-testid="popost-grant-panel" data-render-id={grantState.renderId}>
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>短时下载授权</p>
          <h3>{grant.fileName}</h3>
          <p className={styles.small}>
            sha256 {grant.sha256} · {formatBytes(grant.bytes)} · 用途 {grant.purpose} · 到期 {grant.expiresAt}
          </p>
        </div>
        <a
          className={styles.button}
          data-testid="popost-download-link"
          href={grant.url}
          download={grant.fileName}
          target="_blank"
          rel="noreferrer"
        >
          下载 ZIP
        </a>
      </div>
      <p className={styles.small} data-testid="popost-grant-digest">
        成片摘要 {shortDigest(grant.sha256, 20)} · 版本 {grant.versionId}
      </p>
    </div>
  )
}

function selectedRenderOf(
  renders: PopostRender[] | undefined,
  inspectRenderId: string | null,
): PopostRender | null {
  if (!renders) return null
  return renders.find((render) => render.renderId === inspectRenderId) ?? renders[renders.length - 1] ?? null
}

export function RenderPanel({
  controller,
  dirty,
  blocked,
}: {
  controller: PopostWorkspaceController
  dirty: boolean
  blocked: boolean
}) {
  const state = controller.state
  const selectedEngine = state.engines.find((engine) => engine.engine === state.engine) ?? null
  const engineReady = engineReadyOf(selectedEngine)
  const selectedRender = selectedRenderOf(state.detail?.renders, state.inspectRenderId)
  const disabled = dirty || blocked || state.busy || !controller.canWrite || !state.detail || !engineReady
  const version = state.detail ? state.detail.project.latestVersion : null
  return (
    <>
      <section className={styles.panel} data-testid="popost-render-panel">
        <RenderHeader version={version} />
        {dirty && <p className={styles.errorLine}>配音编排尚未保存，请先保存新版本。</p>}
        <RenderControls
          controller={controller}
          disabled={disabled}
          selectedEngine={selectedEngine}
          engineReady={engineReady}
        />
        <ActionStatus controller={controller} />
        <PreviewArea controller={controller} />
        <GrantPanel controller={controller} />
      </section>
      <ManifestPanel render={selectedRender} />
      <RenderList controller={controller} />
    </>
  )
}
