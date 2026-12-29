'use client'

import type { CanvasConfigNode, ImageWorkflowBinding } from '../../../../../../lib/image-workflow-types.ts'
import { configText, configNodesOf, timeText } from './image-format.ts'
import type { ImageWorkflowController } from './image-workflow-state.ts'
import styles from './image-workflows.module.css'

function TemplateField({ wf, disabled }: { wf: ImageWorkflowController; disabled: boolean }) {
  return (
    <label className={styles.field}>
      <span>工作流模板</span>
      <select
        id="image-workflow-template-select"
        data-testid="image-workflow-template-select"
        value={wf.state.selectedTemplateId}
        disabled={disabled}
        onChange={(event) => {
          wf.selectTemplate(event.target.value)
        }}
      >
        {wf.state.templates.length === 0 ? <option value="">暂无可用工作流模板</option> : null}
        {wf.state.templates.map((template) => (
          <option key={template.templateId} value={template.templateId}>
            {template.name} · 最新 v{template.latestVersion}
          </option>
        ))}
      </select>
    </label>
  )
}

function CanvasField({ wf, disabled }: { wf: ImageWorkflowController; disabled: boolean }) {
  return (
    <label className={styles.field}>
      <span>目标画布</span>
      <select
        id="image-workflow-canvas-select"
        data-testid="image-workflow-canvas-select"
        value={wf.state.selectedCanvasId}
        disabled={disabled}
        onChange={(event) => {
          wf.selectCanvas(event.target.value)
        }}
      >
        {wf.state.canvases.length === 0 ? <option value="">暂无可选画布</option> : null}
        {wf.state.canvases.map((canvas) => (
          <option key={canvas.id} value={canvas.id}>
            {canvas.name} · v{canvas.version} · …{canvas.id.slice(-6)}
          </option>
        ))}
      </select>
    </label>
  )
}

function NodeField({
  wf,
  disabled,
  nodes,
}: {
  wf: ImageWorkflowController
  disabled: boolean
  nodes: CanvasConfigNode[]
}) {
  return (
    <label className={styles.field}>
      <span>配置节点</span>
      <select
        id="image-workflow-node-select"
        data-testid="image-workflow-node-select"
        value={wf.state.selectedNodeId}
        disabled={disabled || nodes.length === 0}
        onChange={(event) => {
          wf.selectNode(event.target.value)
        }}
      >
        {nodes.length === 0 ? <option value="">画布暂无配置节点</option> : null}
        {nodes.map((node) => (
          <option key={node.nodeId} value={node.nodeId}>
            {node.title} · {node.nodeId} · {node.config?.profileKey ?? '缺少配置'}
          </option>
        ))}
      </select>
    </label>
  )
}

function BindingForm({
  wf,
  canWrite,
  nodes,
  selectedNode,
}: {
  wf: ImageWorkflowController
  canWrite: boolean
  nodes: CanvasConfigNode[]
  selectedNode: CanvasConfigNode | null
}) {
  const locked = !canWrite || wf.state.busy !== null
  const selectedTemplate = wf.state.templates.find(
    (template) => template.templateId === wf.state.selectedTemplateId,
  )
  const canvas = wf.state.canvasDetail
  const canBind = !locked && selectedTemplate !== undefined && canvas !== null && selectedNode !== null
  return (
    <div className={styles.formGrid}>
      <TemplateField wf={wf} disabled={locked} />
      <CanvasField wf={wf} disabled={locked} />
      <NodeField wf={wf} disabled={locked} nodes={nodes} />
      <div className={styles.nodeSummary} data-testid="image-workflow-node-config">
        <span className={styles.miniLabel}>节点配置</span>
        <span>{configText(selectedNode?.config)}</span>
      </div>
      <div className={styles.formActions}>
        <p className={styles.panelNote}>
          {canvas ? `画布 v${canvas.version} · 绑定成功后版本递增，失败回滚。` : '请选择目标画布与配置节点。'}
        </p>
        <button
          type="button"
          className="os-button os-button--primary"
          data-testid="image-workflow-bind-button"
          disabled={!canBind}
          onClick={wf.bindConfigNode}
        >
          {wf.state.busy === 'bind' ? '绑定中…' : '绑定到配置节点'}
        </button>
      </div>
    </div>
  )
}

function BindingRow({
  binding,
  active,
  disabled,
  onSelect,
}: {
  binding: ImageWorkflowBinding
  active: boolean
  disabled: boolean
  onSelect: () => void
}) {
  return (
    <>
      <button
        type="button"
        className={active ? `${styles.bindingItem} ${styles.bindingItemActive}` : styles.bindingItem}
        data-testid="image-workflow-binding-item"
        data-binding-id={binding.bindingId}
        data-template-id={binding.templateId}
        data-template-version={binding.templateVersion}
        data-snapshot-hash={binding.templateSnapshotHash}
        data-canvas-id={binding.canvasId}
        data-canvas-version={binding.canvasVersion}
        data-node-id={binding.nodeId}
        data-profile-key={binding.config.profileKey}
        aria-pressed={active}
        disabled={disabled}
        onClick={onSelect}
      >
        <span className={styles.bindingTitle}>
          {binding.templateName} · 模板 v{binding.templateVersion}
        </span>
        <span className={styles.bindingMeta}>{configText(binding.config)}</span>
        <span className={styles.bindingMeta}>
          画布 v{binding.canvasVersion} · {timeText(binding.createdAt)}
        </span>
      </button>
      <details className={styles.panelNote}>
        <summary>绑定详情</summary>
        <span className={styles.bindingMeta}>
          画布 {binding.canvasId} · v{binding.canvasVersion} · 节点 {binding.nodeId} ·{' '}
          {timeText(binding.createdAt)}
        </span>
        <br />
        <span className={styles.hashLine}>
          快照哈希 <code data-testid="image-workflow-binding-hash">{binding.templateSnapshotHash}</code>
        </span>
      </details>
    </>
  )
}

function BindingList({ wf }: { wf: ImageWorkflowController }) {
  return (
    <div className={styles.listBlock} data-testid="image-workflow-binding-list">
      <div className={styles.listHead}>
        <h3>已绑定模板版本</h3>
        <span className={styles.kindBadge}>{wf.state.bindings.length} 条</span>
      </div>
      {wf.state.bindings.length === 0 ? (
        <p className={styles.emptyNote} data-testid="image-workflow-binding-empty">
          当前项目还没有图片工作流绑定，请先选择模板与画布配置节点完成绑定。
        </p>
      ) : (
        <div className={styles.bindingList}>
          {wf.state.bindings.map((binding) => (
            <BindingRow
              key={binding.bindingId}
              binding={binding}
              active={binding.bindingId === wf.state.selectedBindingId}
              disabled={wf.state.busy !== null}
              onSelect={() => {
                wf.selectBinding(binding.bindingId)
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export function BindingPanel({ wf, canWrite }: { wf: ImageWorkflowController; canWrite: boolean }) {
  const nodes = configNodesOf(wf.state.canvasDetail)
  const selectedNode = nodes.find((node) => node.nodeId === wf.state.selectedNodeId) ?? null
  return (
    <section className={styles.panel} data-testid="image-workflow-bindings">
      <div className={styles.panelHead}>
        <div>
          <h2>模板与画布</h2>
          <p className={styles.panelNote}>运行时使用绑定的模板版本。</p>
        </div>
      </div>
      <BindingForm wf={wf} canWrite={canWrite} nodes={nodes} selectedNode={selectedNode} />
      <BindingList wf={wf} />
    </section>
  )
}
