'use client'

import { useEffect, useState } from 'react'
import * as nodeWorkflow from '../../../lib/ic/canvas/node-workflow.ts'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import {
  workflowChoice,
  workflowInput,
  type WorkflowChoice,
} from '../../../lib/ic/canvas/node-workflow-plan.ts'
import { field, nodeDraft, nodeKind } from './canvas-node-plan.ts'
import type { CanvasProjectOption } from './canvas-archive-model.ts'
import type { NodeEdit } from './canvas-node-settings.tsx'
import styles from './CanvasArchive.module.css'
import css from './NodeWorkflow.module.css'

type Props = {
  workspaceId: string
  canvas: CanvasProject
  projects: readonly CanvasProjectOption[]
  edit: NodeEdit
  disabled: boolean
  onSaved: () => void | Promise<void>
}

function message(error: unknown) {
  return error instanceof Error ? error.message : '工作流请求失败，请重试'
}

export function NodeWorkflow(props: Props) {
  const { edit } = props
  const [expanded, setExpanded] = useState(Boolean(edit.node.metadata.workflowRef))
  if (nodeKind(edit.node) === 'text' && !edit.node.metadata.workflowRef) return null
  return (
    <section className={css.panel} aria-label="节点工作流">
      <details open={expanded} onToggle={(e) => setExpanded(e.currentTarget.open)}>
        <summary>节点工作流</summary>
        {expanded && <Binding {...props} />}
      </details>
    </section>
  )
}

function preview({ canvas, edit }: Props, choice: WorkflowChoice | undefined) {
  if (!choice) return null
  try {
    const input = workflowInput(canvas, edit.node, choice, edit.draft)
    return (
      <p className={styles.hint}>
        提示词 → {field(input.parameters.prompt)} · 连线素材 {input.references.length} 项
      </p>
    )
  } catch (error) {
    return (
      <p className={styles.status} data-state="error">
        {message(error)}
      </p>
    )
  }
}

function Result({ result }: { result: Record<string, unknown> }) {
  return (
    <div className={css.receipt}>
      <strong>
        {field(result.status) === 'succeeded' ? '已完成' : field(result.status)} · {field(result.key)}{' '}
        {field(result.version)}
      </strong>
      <span>来源节点 {field(result.sourceNodeId)}</span>
      <span>执行 {field(result.invocationId)}</span>
      {field(result.versionId) && <span>产物版本 {field(result.versionId)}</span>}
    </div>
  )
}

function useWorkflow(props: Props) {
  const { workspaceId, edit, projects } = props
  const { node } = edit
  const saved = asRecord(node.metadata.workflowRef)
  const hasBinding = Boolean(node.metadata.workflowRef)
  const result = asRecord(node.metadata.workflowResult)
  const [projectId, project] = useState(field(saved?.projectId) || projects.find((p) => p.canWrite)?.id || '')
  const [options, setOptions] = useState<WorkflowChoice[]>([])
  const [index, choose] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let active = true
    void nodeWorkflow
      .listNodeWorkflows(workspaceId)
      .then((list) => {
        if (!active) return
        setOptions(list)
        const bound = workflowChoice(list, saved)
        if (bound) choose(String(list.indexOf(bound)))
        else if (hasBinding) fail('原工作流已换版或不可用，请核对授权后重新选择')
        else if (!list.length) fail('暂无已授权的工作流版本')
      })
      .catch((e) => {
        if (active) fail(message(e))
      })
    return () => {
      active = false
    }
  }, [workspaceId, saved, hasBinding])
  const choice = index ? options[Number(index)] : undefined
  return {
    saved,
    hasBinding,
    result,
    projectId,
    project,
    options,
    index,
    choose,
    busy,
    setBusy,
    error,
    fail,
    notice,
    setNotice,
    choice,
  }
}

type State = ReturnType<typeof useWorkflow>

function selection(
  { edit, projects, disabled }: Props,
  { choice, options, saved, projectId, result, busy }: State,
) {
  const { draft, node } = edit
  const bound =
    choice &&
    workflowChoice(options, saved) === choice &&
    saved?.projectId === projectId &&
    draft === nodeDraft(node)
  const original = originalReceipt(result, node.id, saved)
  const locked = busy || disabled || edit.dirty
  const writable = projects.some((p) => p.id === projectId && p.canWrite)
  return { original, bound, locked, writable }
}

function originalReceipt(result: State['result'], id: string, saved: State['saved']) {
  return result && result.sourceNodeId === id && result.requestKey === saved?.requestKey ? result : null
}

type Action = 'save' | 'clear' | 'run'
function actions(
  { workspaceId, canvas, edit, onSaved }: Props,
  state: State,
  selectionState: ReturnType<typeof selection>,
) {
  const { original, locked } = selectionState
  const { projectId, choice, setBusy, fail, setNotice } = state
  const { draft, node } = edit
  return async function act(action: Action) {
    if (locked) return
    setBusy(true)
    fail('')
    setNotice('')
    try {
      const ctx = { workspaceId, canvas, nodeId: node.id, projectId }
      if (action === 'run') {
        const receipt = await nodeWorkflow.runNodeWorkflow(ctx)
        if (
          original &&
          original.invocationId === receipt.invocationId &&
          original.status === receipt.status &&
          original.versionId === receipt.versionId
        ) {
          setNotice('已核对原单')
          return
        }
      } else {
        await nodeWorkflow.saveNodeWorkflow(ctx, action === 'clear' ? null : choice!, draft)
      }
      await onSaved()
    } catch (e) {
      fail(message(e))
    } finally {
      setBusy(false)
    }
  }
}

function Inputs({ state, locked, projects }: { state: State; locked: boolean; projects: Props['projects'] }) {
  const { index, choose, options, fail, setNotice, projectId, project } = state
  return (
    <div className={css.inputs}>
      <label>
        工作流版本
        <select
          className={styles.select}
          value={index}
          disabled={locked}
          onChange={(e) => {
            choose(e.target.value)
            fail('')
            setNotice('')
          }}
        >
          <option value="">选择已授权的版本</option>
          {options.map((item, i) => (
            <option key={JSON.stringify(item.binding)} value={i}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        输出项目
        <select
          className={styles.select}
          value={projectId}
          disabled={locked}
          onChange={(e) => project(e.target.value)}
        >
          <option value="">选择项目</option>
          {projects
            .filter((p) => p.canWrite)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </select>
      </label>
    </div>
  )
}

function Controls({
  state,
  selected,
  act,
}: {
  state: State
  selected: ReturnType<typeof selection>
  act: (action: Action) => Promise<void>
}) {
  const { choice, hasBinding, busy } = state
  const { locked, writable, bound, original } = selected
  return (
    <div className={styles.inlineControls}>
      <button
        className={styles.button}
        type="button"
        disabled={locked || !choice || !writable}
        onClick={() => void act('save')}
      >
        保存绑定
      </button>
      {hasBinding && (
        <button className={styles.button} type="button" disabled={locked} onClick={() => void act('clear')}>
          解除绑定
        </button>
      )}
      <button
        className={styles.primaryButton}
        type="button"
        disabled={locked || !bound || !writable}
        onClick={() => void act('run')}
      >
        {busy ? '处理中…' : original && bound ? '查询原单' : '运行工作流'}
      </button>
    </div>
  )
}

function Binding(props: Props) {
  const { edit, projects } = props
  const { draft } = edit
  const state = useWorkflow(props)
  const { hasBinding, choice, error, notice } = state
  const selected = selection(props, state)
  const { locked, original } = selected
  return (
    <div className={styles.fieldGroup}>
      <Inputs state={state} locked={locked} projects={projects} />
      {hasBinding && (
        <label>
          节点提示词
          <textarea
            className={styles.select}
            value={draft}
            disabled={locked}
            onChange={(e) => edit.changeDraft(e.target.value)}
          />
        </label>
      )}
      {preview(props, choice)}
      {edit.dirty && <p className={styles.hint}>请先保存节点模式和参数</p>}
      <Controls state={state} selected={selected} act={actions(props, state, selected)} />
      {error && (
        <p role="alert" className={styles.status} data-state="error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className={styles.status}>
          {notice}
        </p>
      )}
      {original && <Result result={original} />}
    </div>
  )
}
