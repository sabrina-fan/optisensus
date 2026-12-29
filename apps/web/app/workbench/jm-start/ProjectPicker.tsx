'use client'

import { useRouter, useSearchParams } from 'next/navigation.js'
import { useRef, useTransition } from 'react'
import type { ProjectSummary } from '../../../lib/workbench-model.ts'
import {
  type BeforeProjectChange,
  useBeforeProjectChange,
  useProjectChangeBusy,
} from '../[workbench]/projects/[projectId]/narration/project-change.ts'
import { ProjectNavigationProvider, useProjectNavigation } from '../blocks/ProjectNavigation.tsx'
import styles from './start.module.css'

export type ProjectPickerProps = {
  projects: readonly Pick<ProjectSummary, 'id' | 'name'>[]
  current: string
  onBeforeProjectChange?: (change: Parameters<BeforeProjectChange>[0]) => boolean | Promise<boolean>
}

function projectHref(projectId: string) {
  const url = new URL(window.location.href)
  url.searchParams.set('projectId', projectId)
  return url.pathname + url.search + url.hash
}

export function ProjectPicker({ current, projects, onBeforeProjectChange }: ProjectPickerProps) {
  const router = useRouter()
  const query = useSearchParams()
  const busy = useProjectChangeBusy()
  const workspaceGuard = useBeforeProjectChange()
  const beforeChange = onBeforeProjectChange ?? workspaceGuard
  const [routing, startTransition] = useTransition()
  const picker = useRef<HTMLSelectElement>(null)

  return (
    <ProjectNavigationProvider
      current={{ workbench: 'jm', workspaceId: query.get('workspaceId') ?? '', projectId: current }}
      scopeKey={query.get('taskId') ?? current}
      projects={projects}
      busy={busy || routing}
      returnFocus={picker}
      beforeSwitch={({ from, to }) =>
        beforeChange?.({
          currentProjectId: from.projectId,
          projectId: to.projectId,
          href: projectHref(to.projectId),
        }) ?? true
      }
      onSwitch={({ to }) => startTransition(() => router.push(projectHref(to.projectId)))}
    >
      <ProjectSelect ref={picker} />
    </ProjectNavigationProvider>
  )
}

function ProjectSelect({ ref }: { ref: React.Ref<HTMLSelectElement> }) {
  const { current, projects, pending, disabled, error, requestSwitch } = useProjectNavigation()
  return (
    <div className={styles.selection}>
      <select
        ref={ref}
        aria-label="当前项目"
        disabled={disabled}
        aria-busy={pending}
        aria-disabled={disabled}
        className={styles.picker}
        title={projects.find((project) => project.id === current.projectId)?.name}
        value={current.projectId}
        onChange={(event) => void requestSwitch(event.currentTarget.value)}
      >
        {projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
          </option>
        ))}
      </select>
      {error && <span role="alert">切换失败，请重试</span>}
    </div>
  )
}
