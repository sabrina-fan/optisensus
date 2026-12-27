'use client'

import { useState } from 'react'
import { AuditPanel } from './AuditPanel.tsx'
import { CanvasPanel } from './CanvasPanel.tsx'
import { ChangePanel } from './ChangePanel.tsx'
import { GrantPanel } from './GrantPanel.tsx'
import { RunPanel } from './RunPanel.tsx'
import type { AssistantWorkspaceOption } from './assistant-types.ts'
import { useAssistantLabState } from './use-assistant-lab.ts'
import styles from './AssistantLab.module.css'

type Props = {
  workspaces: readonly AssistantWorkspaceOption[]
  initialWorkspaceId: string
}

type LabState = ReturnType<typeof useAssistantLabState>

function LabHeader(props: {
  workspaces: readonly AssistantWorkspaceOption[]
  workspaceId: string
  canWrite: boolean
  onWorkspaceChange: (value: string) => void
}) {
  return (
    <header className={styles.header}>
      <p className={styles.eyebrow}>IC-010 · 无限画布 · 画布助手与工具调用</p>
      <h1 className={styles.title}>受控画布助手、独立 MCP 授权与变更审计</h1>
      <p className={styles.lede}>
        画布助手经中台统一模型网关调用已发布模型，并持有独立 MCP
        工具授权；只执行本人授权范围内的结构化画布节点操作，写操作保存为待确认变更，支持确认、拒绝、撤销与审计。仅使用合成画布、临时
        PostgreSQL、本机模拟服务和离线 Chromium，不连接真实外网、Codex、COS、付费任务或生产库。
      </p>
      <div className={styles.toolbar}>
        <label className={styles.field} htmlFor="assistant-workspace">
          工作空间
          <select
            id="assistant-workspace"
            className={styles.select}
            data-testid="assistant-workspace-select"
            value={props.workspaceId}
            onChange={(event) => props.onWorkspaceChange(event.target.value)}
          >
            {props.workspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>
                {workspace.name} · {workspace.role}
              </option>
            ))}
          </select>
        </label>
        <span className={styles.badge} data-testid="workspace-role">
          {props.canWrite ? '可写成员' : '只读成员'}
        </span>
        <a className={styles.button} href="/workbench">
          返回工作空间总览
        </a>
        <a className={styles.button} href="/ic-001/canvas">
          画布项目管理
        </a>
      </div>
    </header>
  )
}

function LabPanels(props: { lab: LabState; workspaceId: string; canWrite: boolean }) {
  const { lab } = props
  return (
    <>
      <CanvasPanel
        focused={lab.focused}
        canvases={lab.canvases}
        selectedId={lab.selectedCanvasId}
        canvas={lab.canvas}
        canWrite={props.canWrite}
        loading={lab.loading}
        creating={lab.creating}
        error={lab.error}
        onSelect={lab.setSelectedCanvasId}
        onCreate={lab.createCanvas}
        onRefresh={() => void lab.reloadCanvases()}
      />
      <GrantPanel
        workspaceId={props.workspaceId}
        canvas={lab.canvas}
        canWrite={props.canWrite}
        refreshKey={lab.refreshKey}
        onGrantsChange={lab.setGrantList}
        onMutated={lab.onMutated}
      />
      <RunPanel
        refresh={() => void lab.reloadCanvases()}
        workspaceId={props.workspaceId}
        canvas={lab.canvas?.id === lab.selectedCanvasId ? lab.canvas : null}
        grants={lab.grantList}
        canWrite={props.canWrite}
        onMutated={lab.onMutated}
      />
      <ChangePanel
        workspaceId={props.workspaceId}
        canvasId={lab.canvas?.id ?? ''}
        canWrite={props.canWrite}
        refreshKey={lab.refreshKey}
        onApplied={lab.applyCanvas}
        onMutated={lab.onMutated}
      />
      <AuditPanel
        workspaceId={props.workspaceId}
        canvasId={lab.canvas?.id ?? ''}
        refreshKey={lab.refreshKey}
      />
    </>
  )
}

function LabFooter() {
  return (
    <p className={styles.footer} data-testid="assistant-lab-footer">
      本页仅用于 IC-010 本机验收：模型经中台 MP-005 网关本机模拟，画布与助手数据保存在临时
      PostgreSQL；撤权、越界目标、未授权工具和非法结构均不执行；变更确认/撤销采用版本校验，不修改任何真实外部服务。
    </p>
  )
}

export function AssistantLab({ workspaces, initialWorkspaceId }: Props) {
  const [workspaceId, setWorkspaceId] = useState(initialWorkspaceId)
  const lab = useAssistantLabState(workspaceId)
  const canWrite = workspaces.find((item) => item.id === workspaceId)?.canWrite ?? false

  return (
    <main
      className={styles.lab}
      data-testid="assistant-lab"
      data-workspace-id={workspaceId}
      data-can-write={String(canWrite)}
    >
      <LabHeader
        workspaces={workspaces}
        workspaceId={workspaceId}
        canWrite={canWrite}
        onWorkspaceChange={setWorkspaceId}
      />
      {lab.error ? (
        <p className={styles.errorBanner} role="alert" data-testid="assistant-lab-error">
          {lab.error}
        </p>
      ) : null}
      <LabPanels lab={lab} workspaceId={workspaceId} canWrite={canWrite} />
      <LabFooter />
    </main>
  )
}
