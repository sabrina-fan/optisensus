'use client'

import type { ProjectSummary } from '../../../lib/workbench-model.ts'
import styles from './start.module.css'

export function ProjectPicker({ projects, current }: { projects: ProjectSummary[]; current: string }) {
  if (projects.length === 1) return <strong>当前项目</strong>
  return (
    <select
      aria-label="当前项目"
      className={styles.picker}
      value={current}
      onChange={(event) => {
        const url = new URL(window.location.href)
        url.searchParams.set('projectId', event.currentTarget.value)
        window.location.assign(url)
      }}
    >
      {projects.map((project) => (
        <option key={project.id} value={project.id}>
          {project.name}
        </option>
      ))}
    </select>
  )
}
