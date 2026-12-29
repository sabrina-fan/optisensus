'use client'

import { useRouter, useSearchParams } from 'next/navigation.js'
import { useRef, useTransition, type Ref } from 'react'
import type { ProjectSummary } from '../../../lib/workbench-model.ts'
import {
  type BeforeProjectChange,
  useBeforeProjectChange,
  useProjectChangeBusy,
} from '../[workbench]/projects/[projectId]/narration/project-change.ts'
import {
  ProjectNavigationProvider,
  ProjectSelect,
  useProjectNavigation,
} from '../blocks/ProjectNavigation.tsx'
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
      <JmProjectSelect ref={picker} />
    </ProjectNavigationProvider>
  )
}

function JmProjectSelect({ ref }: { ref: Ref<HTMLSelectElement> }) {
  const { current, projects, pending, disabled, error, requestSwitch } = useProjectNavigation()
  return (
    <div className={styles.selection}>
      <ProjectSelect
        ref={ref}
        current={current}
        projects={projects}
        pending={pending}
        disabled={disabled}
        requestSwitch={requestSwitch}
        className={styles.picker}
      />
      {error && <span role="alert">切换失败，请重试</span>}
    </div>
  )
}
