'use client'

import { useEffect, useRef, useState } from 'react'
import { deliveryBasePath } from '../../lib/delivery-model.ts'
import { asRecord, readJsonRecord } from '../../lib/identity-client.ts'
import type { ProjectSummary, WorkbenchKind } from '../../lib/workbench-model.ts'
import { ProjectCover } from './ProjectCover.tsx'
import styles from './home.module.css'

type Props = { workspaceId: string; kind: WorkbenchKind; project: ProjectSummary }
type Preview = { src: string; expires: number }
type Status = '加载预览' | '暂无成品图' | '预览已过期' | '预览不可用' | '预览无权限'

async function requestCover(url: string, signal: AbortSignal): Promise<Preview | Status> {
  try {
    const response = await fetch(url, {
      cache: 'no-store',
      credentials: 'same-origin',
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    })
    if (response.status === 401 || response.status === 403) return '预览无权限'
    if (!response.ok) return '预览不可用'
    return await parseCover(response)
  } catch {
    return '预览不可用'
  }
}

async function parseCover(response: Response): Promise<Preview | Status> {
  const body = await readJsonRecord(response)
  const cover = asRecord(body?.cover)
  if (body?.status !== 'ok' || !cover) return '预览不可用'
  if (cover.state === 'empty') return '暂无成品图'
  if (cover.state === 'expired') return '预览已过期'
  if (cover.state !== 'ready') return '预览不可用'
  return preview(cover)
}

function preview({ jpeg, expiresAt }: Record<string, unknown>): Preview | Status {
  if (typeof jpeg !== 'string' || jpeg.length > 160000 || !/^\/9j\/[A-Za-z0-9+/]+=*$/u.test(jpeg))
    return '预览不可用'
  const expires = typeof expiresAt === 'string' ? Date.parse(expiresAt) : NaN
  return expires > Date.now() ? { src: 'data:image/jpeg;base64,' + jpeg, expires } : '预览已过期'
}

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
          <ProjectCover kind={kind} name={project.name} />
          <span>{value}</span>
        </>
      ) : (
        <img alt={project.name + '成品预览'} src={value.src} onError={() => setValue('预览不可用')} />
      )}
    </span>
  )
}
