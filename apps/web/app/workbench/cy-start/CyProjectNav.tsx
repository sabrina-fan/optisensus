'use client'

import { useSearchParams } from 'next/navigation.js'
import { cyProjectLink, modules, type CyTool } from './cy-links.ts'
import styles from './project.module.css'

const tools = [
  ...modules,
  ['library', '素材库'],
  ['frame-jobs', '取帧批注'],
  ['history', '历史成片'],
  ['script-pairing', '原片配稿'],
  ['manuscript', '原稿校对'],
  ['reference-proposals', '参考片研究'],
  ['edit-approvals', '截图与样片审批'],
  ['revisions', '版本改片'],
] as const

// 浏览器可能只露出聚焦链接的一部分。只滚动导航自身，不移动页面或抢焦点。
function reveal(nav: HTMLElement, link: Element | null) {
  if (!link || nav.scrollWidth <= nav.clientWidth) return
  const bounds = nav.getBoundingClientRect()
  const item = link.getBoundingClientRect()
  const inset = parseFloat(getComputedStyle(nav).paddingInlineStart)
  const start = item.left - bounds.left - inset
  const end = item.right - bounds.right + inset
  if (start < 0) nav.scrollLeft += Math.floor(start)
  else if (end > 0) nav.scrollLeft += Math.ceil(end)
}

function followSelection(nav: HTMLElement | null) {
  if (!nav) return
  const observer = new ResizeObserver(() => {
    reveal(nav, nav.querySelector('a:focus') ?? nav.querySelector('[aria-current]'))
  })
  observer.observe(nav)
  return () => observer.disconnect()
}

export function CyProjectNav({
  workspaceId,
  projectId,
  current,
  revisionsHref,
}: {
  workspaceId: string
  projectId: string
  current: CyTool
  revisionsHref?: string | undefined
}) {
  const query = useSearchParams()
  function destination(tool: CyTool) {
    const base = cyProjectLink(workspaceId, projectId, tool)
    if (current === 'edit-approvals' && tool === 'revisions') return revisionsHref ?? base
    if (current !== 'revisions') return base
    if (tool === 'revisions') return '#cy-annotate'
    if (tool !== 'edit-approvals') return base
    const [editId] = query.getAll('editId')
    if (!editId || query.getAll('editId').length !== 1) return base
    const flow = new URLSearchParams({ editId })
    if (query.get('studio') === '1') flow.set('studio', '1')
    return base + '&' + flow
  }
  return (
    <nav
      ref={followSelection}
      onFocus={(event) => reveal(event.currentTarget, event.target)}
      className={styles.tools}
      aria-label="项目导航"
    >
      {tools.map(([tool, title]) => (
        <a key={tool} aria-current={current === tool ? 'page' : undefined} href={destination(tool)}>
          {title}
        </a>
      ))}
    </nav>
  )
}
