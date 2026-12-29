'use client'

import { useEffect, useState } from 'react'
import type { WorkbenchDetail } from '../../lib/workbench-model.ts'
import styles from './DeliveryArchiveProject.module.css'

export function useArchiveProject({ projects }: WorkbenchDetail) {
  const [selected, setSelected] = useState(projects[0]?.id ?? '')
  const projectId = projects.some((project) => project.id === selected) ? selected : (projects[0]?.id ?? '')
  useEffect(() => {
    if (selected !== projectId) setSelected(projectId)
  }, [projectId, selected])
  return { projectId, onProjectChange: setSelected }
}

export function ArchiveProjectSelect({
  detail,
  projectId,
  onProjectChange,
  area,
}: {
  detail: WorkbenchDetail
  projectId: string
  onProjectChange: (id: string) => void
  area: 'draft' | 'delivery'
}) {
  const draft = area === 'draft'
  const writable = draft ? '可读写' : '可归档'
  const readonly = draft ? '只读' : '只读可下载'
  return (
    <label className={styles.project}>
      <span>{draft ? '草稿所属项目' : '交付所属项目'}</span>
      <select
        className="os-input"
        data-testid={draft ? 'draft-project-select' : 'delivery-project-select'}
        value={projectId}
        onChange={(event) => onProjectChange(event.target.value)}
      >
        {detail.projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}（{project.canWrite ? writable : readonly}）
          </option>
        ))}
      </select>
    </label>
  )
}
