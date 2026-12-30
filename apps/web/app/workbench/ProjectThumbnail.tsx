'use client'

import { useEffect, useRef, useState } from 'react'
import { deliveryBasePath } from '../../lib/delivery-model.ts'
import { requestCover, type Preview, type Status } from '../../lib/project-cover-client.ts'
import type { ProjectSummary, WorkbenchKind } from '../../lib/workbench-model.ts'
import { StudioMark } from './StudioPoster.tsx'
import styles from './home.module.css'

type Props = { workspaceId: string; kind: WorkbenchKind; project: ProjectSummary }
function usePreview(path: string) {
  const ref = useRef<HTMLSpanElement>(null)
  const [value, setValue] = useState<Status | Preview>('加载预览')
  useEffect(() => {
    const target = ref.current
    if (!target) return
    const controller = new AbortController()
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      observer.disconnect()
      void requestCover(path, controller.signal).then((result) => {
        if (!controller.signal.aborted) setValue(result)
      })
    })
    observer.observe(target)
    return () => {
      controller.abort()
      observer.disconnect()
    }
  }, [path])
  useEffect(() => {
    if (typeof value === 'string') return
    function clear() {
      setValue('预览已过期')
    }
    const timer = window.setTimeout(clear, value.expires - Date.now())
    window.addEventListener('pagehide', clear)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pagehide', clear)
    }
  }, [value])
  return { ref, value, setValue }
}

export function ProjectThumbnail({ workspaceId, kind, project }: Props) {
  const { ref, value, setValue } = usePreview(deliveryBasePath(workspaceId, kind, project.id) + '/cover')
  return (
    <span className={styles.thumb} ref={ref}>
      {typeof value === 'string' ? (
        <>
          <StudioMark kind={kind} />
          <span>{value}</span>
        </>
      ) : (
        <img alt={project.name + '成品预览'} src={value.src} onError={() => setValue('预览不可用')} />
      )}
    </span>
  )
}
