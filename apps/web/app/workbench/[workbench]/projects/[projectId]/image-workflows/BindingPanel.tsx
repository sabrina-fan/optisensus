'use client'

import type { CanvasConfigNode } from '../../../../../../lib/image-workflow-types.ts'
import type { ReactNode } from 'react'
import { configText, configNodesOf } from './image-format.ts'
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

function bindingHint(canWrite: boolean, hasCanvas: boolean) {
  if (!canWrite) return '模板绑定由工作台管理员维护。'
  return hasCanvas ? '绑定成功后版本递增，失败回滚。' : '请选择目标画布与配置节点。'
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
          {canvas && `画布 v${canvas.version} · `}
          {bindingHint(canWrite, Boolean(canvas))}
        </p>
        <button
          type="button"
          className={canWrite ? 'os-button os-button--primary' : 'os-button os-button--ghost'}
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

export function BindingPanel({
  wf,
  canWrite,
  children,
}: {
  wf: ImageWorkflowController
  canWrite: boolean
  children?: ReactNode
}) {
  const nodes = configNodesOf(wf.state.canvasDetail)
  const selectedNode = nodes.find((node) => node.nodeId === wf.state.selectedNodeId) ?? null
  return (
    <section className={styles.panel} data-testid="image-workflow-bindings">
      <div className={styles.panelHead}>
        <div>
          <h2>{canWrite ? '模板与画布' : '模板与画布（只读）'}</h2>
          <p className={styles.panelNote}>运行时使用绑定的模板版本。</p>
        </div>
      </div>
      <BindingForm wf={wf} canWrite={canWrite} nodes={nodes} selectedNode={selectedNode} />
      {children}
    </section>
  )
}
