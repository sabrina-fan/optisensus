'use client'

import { useRouter } from 'next/navigation.js'
import { useRef, useState, useTransition } from 'react'
import type { ProjectSummary } from '../../../lib/workbench-model.ts'
import styles from './start.module.css'

export type ProjectPickerProps = {
  projects: readonly Pick<ProjectSummary, 'id' | 'name'>[]
  current: string
  onBeforeProjectChange?: (change: {
    currentProjectId: string
    projectId: string
    href: string
  }) => boolean | Promise<boolean>
}

export function ProjectPicker({ projects, current, onBeforeProjectChange }: ProjectPickerProps) {
  const router = useRouter()
  const checking = useRef(false)
  const [pending, startTransition] = useTransition()
  const [failed, setFailed] = useState(false)

  function changeProject(select: HTMLSelectElement) {
    const projectId = select.value
    select.value = current
    if (checking.current || pending || !projectId || projectId === current) return

    const source = window.location.href
    const url = new URL(source)
    url.searchParams.set('projectId', projectId)
    const href = url.pathname + url.search + url.hash
    const active = () => select.isConnected && window.location.href === source && select.value === current
    checking.current = true
    setFailed(false)
    startTransition(async () => {
      try {
        const allowed = onBeforeProjectChange
          ? await onBeforeProjectChange({ currentProjectId: current, projectId, href })
          : true
        if (!active()) return
        if (!allowed) {
          select.focus({ preventScroll: true })
          return
        }
        startTransition(() => router.push(href))
      } catch {
        if (active()) {
          setFailed(true)
          select.focus({ preventScroll: true })
        }
      } finally {
        checking.current = false
      }
    })
  }

  return (
    <div className={styles.selection}>
      <select
        aria-label="当前项目"
        aria-busy={pending}
        aria-disabled={pending}
        className={styles.picker}
        title={projects.find((project) => project.id === current)?.name}
        value={current}
        onChange={(event) => changeProject(event.currentTarget)}
      >
        {projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
          </option>
        ))}
      </select>
      {failed && <span role="alert">切换失败，请重试</span>}
    </div>
  )
}
