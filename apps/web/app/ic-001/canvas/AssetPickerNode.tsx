import { createContext, useContext, useState } from 'react'
import type { CanvasNode } from '../../../lib/canvas-archive-types.ts'
import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import { AssetPicker, ProjectMedia } from '../../workbench/AssetPicker.tsx'
import type { Board } from './use-board.ts'

export const AssetProjects = createContext<WorkbenchDetail | undefined>(undefined)

export function CanvasPicker({ board, detail }: { board: Board; detail: WorkbenchDetail }) {
  const [projectId, choose] = useState('')
  const projects = detail.projects.filter((project) => project.canWrite)
  const selected = projects.find((project) => project.id === projectId)
  if (!detail.canWrite || !projects.length) return null
  return (
    <section>
      <label>
        素材目标项目
        <select value={projectId} onChange={(event) => choose(event.target.value)}>
          <option value="">请选择可写项目</option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </label>
      <AssetPicker
        workbench="ic"
        workspaceId={detail.workspace.id}
        projectId={projectId}
        canWrite={!!selected}
        disabled={board.locked}
        onPick={(asset) => {
          const projectAsset = {
            workspaceId: detail.workspace.id,
            projectId,
            assetId: asset.assetId,
            version: asset.version,
          }
          const node = board.add(
            asset.kind,
            undefined,
            { projectAsset, mimeType: asset.contentType },
            asset.name,
          )
          if (!node) throw new Error('画布已锁定，请重试')
          board.report('已引用「' + asset.name + '」，保存画布后可重开')
        }}
      />
    </section>
  )
}

function valid(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_:-]{1,160}$/u.test(value)
}
function media(kind: string) {
  return kind === 'video' || kind === 'image' || kind === 'audio'
}
export function AssetPickerNode({ node }: { node: CanvasNode }) {
  const detail = useContext(AssetProjects)
  const ref = asRecord(node.metadata.projectAsset)
  const kind = node.type
  if (
    !detail ||
    !ref ||
    detail.workspace.id !== ref.workspaceId ||
    !detail.projects.some((p) => p.id === ref.projectId) ||
    !valid(ref.projectId) ||
    !valid(ref.assetId) ||
    !valid(ref.version) ||
    !media(kind)
  )
    return <span>项目引用不可用</span>
  return (
    <ProjectMedia
      workbench="ic"
      workspaceId={detail.workspace.id}
      projectId={ref.projectId}
      assetId={ref.assetId}
      version={ref.version}
      kind={kind}
      name={node.title}
    />
  )
}
