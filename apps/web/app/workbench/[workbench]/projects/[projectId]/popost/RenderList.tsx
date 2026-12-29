'use client'

import {
  formatBytes,
  renderKindLabel,
  renderStatusLabel,
  shortDigest,
} from '../../../../../../lib/popost-model.ts'
import type { PopostRender } from '../../../../../../lib/popost-types.ts'
import type { PopostWorkspaceController } from './use-popost-workspace.ts'
import styles from './popost.module.css'

function renderDigestLine(render: PopostRender): string {
  const output = render.outputSha256
    ? `${shortDigest(render.outputSha256, 16)} · ${formatBytes(render.outputBytes)}`
    : '未产出成片'
  return `快照 ${shortDigest(render.snapshotDigest, 12)} · 成片 ${output}`
}

function RenderItemSummary({ render }: { render: PopostRender }) {
  return (
    <>
      <div className={styles.renderHead}>
        <strong>
          {renderKindLabel(render.kind)} · {render.engine} · v{render.version}
        </strong>
        <span className={render.status === 'succeeded' ? styles.badge : styles.badgeDanger}>
          {renderStatusLabel(render.status)}
        </span>
      </div>
      <p className={styles.small}>{renderDigestLine(render)}</p>
      <p className={styles.small}>
        尝试 {render.attempt} · {render.fileName ?? '—'} · {render.contentType ?? '—'}
      </p>
      {render.errorCode ? (
        <p className={styles.errorLine} data-testid="popost-render-error">
          {render.errorCode}：{render.errorMessage}
        </p>
      ) : null}
    </>
  )
}

function RenderItemActions({
  controller,
  render,
}: {
  controller: PopostWorkspaceController
  render: PopostRender
}) {
  const state = controller.state
  return (
    <div className={styles.renderActions}>
      {render.status === 'failed' ? (
        <button
          type="button"
          className={styles.smallButton}
          data-testid={`popost-retry-${render.renderId}`}
          disabled={state.busy || !controller.canWrite}
          onClick={() => void controller.actions.retryRender(render.renderId)}
        >
          重试渲染
        </button>
      ) : null}
      {render.status === 'succeeded' ? (
        <button
          type="button"
          className={styles.smallButton}
          data-testid={`popost-grant-${render.renderId}`}
          disabled={state.busy}
          onClick={() => void controller.actions.requestGrant(render.renderId)}
        >
          申请下载授权
        </button>
      ) : null}
    </div>
  )
}

function RenderItem({
  controller,
  render,
  selected,
}: {
  controller: PopostWorkspaceController
  render: PopostRender
  selected: boolean
}) {
  return (
    <li
      className={selected ? styles.renderItemSelected : styles.renderItem}
      data-testid="popost-render-item"
      data-render-id={render.renderId}
      data-kind={render.kind}
      data-status={render.status}
      data-engine={render.engine}
      data-version={render.version}
      data-attempt={render.attempt}
      data-snapshot-digest={render.snapshotDigest}
      data-output-sha={render.outputSha256 ?? ''}
      data-request-key={render.requestKey}
    >
      <button
        type="button"
        className={styles.renderSelect}
        data-testid={`popost-inspect-${render.renderId}`}
        onClick={() => controller.actions.selectRender(render.renderId)}
      >
        <RenderItemSummary render={render} />
      </button>
      <RenderItemActions controller={controller} render={render} />
    </li>
  )
}

function RendersPanelHead({ count }: { count: number }) {
  return (
    <div className={styles.panelHead}>
      <div>
        <h2>渲染记录</h2>
      </div>
      <span className={styles.badgeMuted}>{count} 条记录</span>
    </div>
  )
}

export function RenderList({ controller }: { controller: PopostWorkspaceController }) {
  const state = controller.state
  if (!state.detail) {
    return (
      <section className={styles.panel} data-testid="popost-renders-panel">
        <h2>渲染记录</h2>
        <p className={styles.empty} data-testid="popost-renders-empty">
          {controller.canWrite
            ? '先创建或选择场景工程，再生成预览与整片渲染。'
            : state.projects.length
              ? '选择已有工程可查看渲染记录。'
              : state.transfer
                ? '交接草稿暂无渲染记录。'
                : '只读示例，暂无渲染记录。'}
        </p>
      </section>
    )
  }
  const renders = state.detail.renders
  return (
    <section className={styles.panel} data-testid="popost-renders-panel">
      <RendersPanelHead count={renders.length} />
      {renders.length === 0 ? (
        <p className={styles.empty} data-testid="popost-renders-empty">
          {controller.canWrite
            ? '还没有渲染记录。点击「生成预览」核对画面与清单，或点击「渲染整片并打包」输出 ZIP。'
            : '该工程暂无渲染记录。'}
        </p>
      ) : (
        <ul className={styles.renderList} data-testid="popost-render-list">
          {renders.map((render) => (
            <RenderItem
              key={render.renderId}
              controller={controller}
              render={render}
              selected={state.inspectRenderId === render.renderId}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
