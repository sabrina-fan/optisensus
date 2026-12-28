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
      <p className={styles.eyebrow}>IC-010 · 画布助手验收页</p>
      <h1 className={styles.title}>受控画布助手、独立 MCP 授权与变更审计</h1>
      <p className={styles.lede}>
        新建的画布会保存到所选工作空间。运行助手会调用当前环境配置的模型，可能产生费用。日常创作请进入画布项目，在画布中打开助手。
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
        <a
          className={styles.button}
          href={'/ic-001/canvas?workspaceId=' + encodeURIComponent(props.workspaceId)}
        >
          进入画布项目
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
      请使用测试空间和合成素材。助手只能在本人授权的范围内调用工具。画布变更需确认后才会应用，可拒绝、撤销或查看审计记录。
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
