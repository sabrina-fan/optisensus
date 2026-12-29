'use client'

import { useEffect, useState } from 'react'
import type { CanvasNode, CanvasProject } from '../../../lib/canvas-archive-types.ts'
import type { CanvasProjectOption } from './canvas-archive-model.ts'
import { DepthJobPanel } from '../../depth/DepthJobPanel.tsx'
import type { DepthSourceOption } from '../../depth/depth-job-model.ts'
import depthStyles from '../../depth/DepthJobPanel.module.css'
import styles from './CanvasArchive.module.css'

function sourceOf(node: CanvasNode): DepthSourceOption | null {
  const reference = node.metadata.assetReference
  if (typeof reference !== 'object' || reference === null) return null
  const record = reference as Record<string, unknown>
  if (typeof record.assetId !== 'string' || typeof record.versionId !== 'string') return null
  if (record.assetId.length === 0 || record.versionId.length === 0) return null
  return { nodeId: node.id, title: node.title, assetId: record.assetId, versionId: record.versionId }
}

function sourcesOf(canvas: CanvasProject): DepthSourceOption[] {
  return canvas.document.nodes
    .filter((node) => node.type === 'video')
    .map(sourceOf)
    .filter((source): source is DepthSourceOption => source !== null)
}

function useProjectSelection(
  projects: readonly CanvasProjectOption[],
): [string, (projectId: string) => void] {
  const [projectId, setProjectId] = useState(projects[0]?.id ?? '')
  useEffect(() => {
    setProjectId((current) =>
      projects.some((project) => project.id === current) ? current : (projects[0]?.id ?? ''),
    )
  }, [projects])
  return [projectId, setProjectId]
}

function ProjectSelect(props: {
  projects: readonly CanvasProjectOption[]
  value: string
  onChange: (projectId: string) => void
}) {
  return (
    <label className={depthStyles.sourceField} htmlFor="canvas-depth-project-select">
      深度任务项目
      <select
        id="canvas-depth-project-select"
        className={depthStyles.select}
        data-testid="canvas-depth-project-select"
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      >
        {props.projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
            {props.projects.some((item) => item.id !== project.id && item.name === project.name)
              ? ' · ' + project.id.slice(-8)
              : ''}
          </option>
        ))}
      </select>
    </label>
  )
}

export function CanvasDepthPanel(props: {
  workspaceId: string
  canvas: CanvasProject
  canWrite: boolean
  projects: readonly CanvasProjectOption[]
  onSettled: () => void | Promise<void>
}) {
  const { workspaceId, canvas, canWrite, projects, onSettled } = props
  const [projectId, setProjectId] = useProjectSelection(projects)
  const selectedProject = projects.find((project) => project.id === projectId) ?? null
  const sources = sourcesOf(canvas)
  return (
    <section
      className={styles.subPanel}
      data-testid="canvas-depth-panel"
      data-workspace-id={workspaceId}
      data-canvas-id={canvas.id}
      data-canvas-version={String(canvas.version)}
      data-project-id={projectId}
    >
      <h3>云深度处理</h3>
      {projects.length === 0 ? (
        <p className={styles.empty} data-testid="canvas-depth-no-project">
          当前工作空间暂无项目，无法提交深度任务。
        </p>
      ) : (
        <>
          <ProjectSelect projects={projects} value={projectId} onChange={setProjectId} />
          {!canWrite ? (
            <p className={depthStyles.warning} data-testid="canvas-depth-readonly">
              当前角色只读，深度任务仅可查看。
            </p>
          ) : null}
          <DepthJobPanel
            key={canvas.id}
            testId="canvas-depth-job-panel"
            heading="深度视频与相机轨迹"
            hint="回写成功后，深度视频和轨迹会连入画布并保存新版本。"
            workspaceId={workspaceId}
            workbench="ic"
            projectId={projectId}
            canWrite={canWrite && selectedProject?.canWrite === true}
            target={{
              trigger: 'canvas',
              canvasId: canvas.id,
              expectedVersion: canvas.version,
              sources,
            }}
            defaultProfileKey="depth-track"
            defaultFrameCount={6}
            onSettled={onSettled}
          />
        </>
      )}
    </section>
  )
}
