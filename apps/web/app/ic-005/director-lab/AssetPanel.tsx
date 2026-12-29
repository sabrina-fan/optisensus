'use client'

import { ModelLibrary } from './ModelLibrary.tsx'
import { shapes } from './primitives.ts'
import { ObjectManager } from './ObjectManager.tsx'
import { CrowdPanel } from './CrowdPanel.tsx'
import layout from './StageLayout.module.css'
import type { DirectorAsset } from './model.ts'
import type { LoadStatus } from './use-model-load-actions.ts'
import type { ControllerActions, DirectorLabController } from './use-director-lab.ts'
import inspector from './StageInspector.module.css'
import feedback from './StageFeedback.module.css'
import styles from './DirectorLab.module.css'

const SOURCE_LABEL: Record<string, string> = {
  fixture: '合成夹具',
  local: '本机文件',
  builtin: '内置',
}

function assetStatus(
  controller: DirectorLabController,
  asset: DirectorAsset,
): { status: string; text: string } {
  const state = controller.runtime[asset.id]
  if (!state) return { status: 'loading', text: '加载中…' }
  if (state.status === 'ready') return { status: 'ready', text: `已加载 v${state.version}` }
  if (state.status === 'loading') return { status: 'loading', text: '加载中…' }
  if (state.status === 'missing') return { status: 'missing', text: `v${asset.version} 需重新导入` }
  return { status: 'error', text: `加载失败：${state.error ?? '未知错误'}` }
}

function AssetDescription({ asset }: { asset: DirectorAsset }) {
  return (
    <span className={styles.muted}>
      {asset.kind === 'character' ? '角色' : '模型'} · v{asset.version} ·{' '}
      {asset.sourceRef?.startsWith('project-model:')
        ? '项目副本'
        : (SOURCE_LABEL[asset.source] ?? asset.source)}{' '}
      {asset.mimeType === 'model/gltf-binary' ? 'GLB' : ''}
    </span>
  )
}
function AssetRow({ controller, asset }: { controller: DirectorLabController; asset: DirectorAsset }) {
  const info = assetStatus(controller, asset)
  const badgeClass =
    info.status === 'ready'
      ? feedback.badgeOk
      : info.status === 'loading'
        ? feedback.badgeWait
        : feedback.badgeError
  return (
    <li
      className={styles.assetRow}
      data-testid={`director-asset-${asset.id}`}
      data-asset-id={asset.id}
      data-source={asset.source}
      data-status={info.status}
      data-version={asset.version}
      data-sha256={asset.sha256 ?? ''}
      data-storage-key={asset.storageKey ?? ''}
    >
      <div>
        <strong>{asset.name}</strong> <AssetDescription asset={asset} />
      </div>
      <span className={`${feedback.badge} ${badgeClass}`} data-testid={`director-asset-status-${asset.id}`}>
        {info.text}
        {info.status === 'error' &&
          (asset.source === 'builtin' || asset.sourceRef?.startsWith('project-model:')) && (
            <button type="button" onClick={controller.actions.retryActor}>
              {asset.source === 'builtin' ? '重试加载人偶' : '重试加载模型'}
            </button>
          )}
      </span>
    </li>
  )
}

function LoadStatusBox({ status }: { status: LoadStatus }) {
  const title =
    status.state === 'error'
      ? '模型加载失败'
      : status.state === 'ok'
        ? '模型加载成功'
        : status.state === 'loading'
          ? '模型加载中'
          : '模型加载'
  return (
    <div
      className={feedback.loadStatusBox}
      data-testid="director-load-status"
      data-state={status.state}
      role="status"
    >
      <strong>{title}</strong>
      <span>{status.text}</span>
    </div>
  )
}

function LocalFileButton(props: { disabled: boolean; onFile: (file: File[]) => void }) {
  return (
    <label className={styles.fileButton}>
      <span>导入 FBX / OBJ（含 MTL、贴图 ≤ 512 KB）</span>
      <input
        className={styles.fileInput}
        type="file"
        multiple
        accept=".fbx,.obj,.mtl,.png,.jpg,.jpeg,.webp"
        data-testid="director-local-file"
        disabled={props.disabled}
        onChange={(event) => {
          const file = Array.from(event.currentTarget.files ?? [])
          event.currentTarget.value = ''
          if (file.length) props.onFile(file)
        }}
      />
    </label>
  )
}

function LoadButtons(props: { loading: boolean; actions: ControllerActions }) {
  const { loading, actions } = props
  return (
    <div className={styles.buttonRow}>
      <button
        type="button"
        className={styles.secondaryButton}
        data-testid="director-add-character"
        onClick={() => actions.addCharacter()}
      >
        添加角色
      </button>
      <button
        type="button"
        className={styles.secondaryButton}
        data-testid="director-load-prop"
        disabled={loading}
        onClick={() => void actions.loadProp()}
      >
        加载合成道具模型
      </button>
      <LocalFileButton disabled={loading} onFile={(file) => void actions.importLocalFile(file)} />
      <button
        type="button"
        className={layout.sample}
        data-testid="director-load-broken"
        disabled={loading}
        onClick={() => void actions.loadBroken()}
      >
        加载损坏样例（应失败）
      </button>
    </div>
  )
}

function LoadFailure({ failure, onClear }: { failure: string; onClear: () => void }) {
  return (
    <div className={feedback.failureBox} data-testid="director-load-failure" role="alert">
      <span>模型加载失败已阻止取景写回：{failure}</span>
      <button
        type="button"
        className={styles.secondaryButton}
        data-testid="director-clear-load-error"
        onClick={onClear}
      >
        清除加载错误
      </button>
    </div>
  )
}

function LoadControls({ controller }: { controller: DirectorLabController }) {
  return (
    <div className={inspector.loadGrid}>
      <LoadStatusBox status={controller.loadStatus} />
      <LoadButtons loading={controller.loading} actions={controller.actions} />
      {controller.loadFailure !== null && (
        <LoadFailure failure={controller.loadFailure} onClear={() => controller.actions.clearLoadError()} />
      )}
    </div>
  )
}

function AssetSummaryLists({ controller }: { controller: DirectorLabController }) {
  const { project } = controller
  return (
    <div className={styles.assetColumns}>
      <div>
        <h4 className={styles.subTitle}>素材与版本</h4>
        <ul className={styles.assetList}>
          {project.assets.map((asset) => (
            <AssetRow key={asset.id} controller={controller} asset={asset} />
          ))}
        </ul>
      </div>
    </div>
  )
}

export function AssetPanel({ controller }: { controller: DirectorLabController }) {
  const { project } = controller
  return (
    <aside className={layout.library} data-testid="director-asset-panel" aria-label="场景与素材">
      <div id="stage-objects" tabIndex={-1}>
        <ObjectManager controller={controller} />
      </div>
      <section id="stage-add" tabIndex={-1}>
        <div className={styles.sectionHead}>
          <h3>角色与模型</h3>
          <span className={styles.muted}>
            {project.assets.length} 素材 · {project.objects.length} 场景对象
          </span>
        </div>
        <LoadControls controller={controller} />
        <ModelLibrary controller={controller} />
        <div className={styles.buttonRow} role="group" aria-label="几何体">
          {shapes.map(({ key, name }) => (
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={controller.loading || controller.capturing}
              key={key}
              onClick={() => controller.actions.addShape(key)}
            >
              添加{name}
            </button>
          ))}
        </div>
        <CrowdPanel controller={controller} />

        <AssetSummaryLists controller={controller} />
      </section>
    </aside>
  )
}
