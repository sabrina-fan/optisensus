'use client'

import { useLayoutEffect, useRef, useState } from 'react'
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
      <h1 className={styles.title}>画布助手验收页</h1>
      <p className={styles.lede}>
        新建的画布会保存到所选工作空间。运行助手会调用当前环境配置的模型，可能产生费用。日常创作请进入画布项目。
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
      <div className={styles.workspace}>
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
        <RunPanel
          refresh={() => void lab.reloadCanvases()}
          workspaceId={props.workspaceId}
          canvas={lab.canvas}
          grants={lab.grantList}
          canWrite={props.canWrite}
          onMutated={lab.onMutated}
        />
      </div>
      <GrantPanel
        key={'grant-' + lab.canvas?.id}
        workspaceId={props.workspaceId}
        canvas={lab.canvas}
        canWrite={props.canWrite}
        refreshKey={lab.refreshKey}
        onGrantsChange={lab.setGrantList}
        onMutated={lab.onMutated}
      />
      <ChangePanel
        key={'change-' + lab.canvas?.id}
        workspaceId={props.workspaceId}
        canvasId={lab.canvas?.id ?? ''}
        canWrite={props.canWrite}
        refreshKey={lab.refreshKey}
        onApplied={lab.applyCanvas}
        onMutated={lab.onMutated}
      />
      <AuditPanel
        key={lab.canvas?.id}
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
  const previous = useRef(workspaceId)
  useLayoutEffect(() => {
    if (previous.current !== workspaceId)
      document.getElementById('assistant-workspace')?.focus({ preventScroll: true })
    previous.current = workspaceId
  }, [workspaceId])
  return (
    <WorkspaceLab
      key={workspaceId}
      workspaces={workspaces}
      workspaceId={workspaceId}
      setWorkspaceId={setWorkspaceId}
    />
  )
}
function WorkspaceLab({
  workspaceId,
  workspaces,
  setWorkspaceId,
}: {
  workspaceId: string
  workspaces: Props['workspaces']
  setWorkspaceId: (id: string) => void
}) {
  const lab = useAssistantLabState(workspaceId)
  const canWrite = !lab.denied && !!workspaces.find((item) => item.id === workspaceId)?.canWrite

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
      <LabPanels lab={lab} workspaceId={workspaceId} canWrite={canWrite} />
      <LabFooter />
    </main>
  )
}
