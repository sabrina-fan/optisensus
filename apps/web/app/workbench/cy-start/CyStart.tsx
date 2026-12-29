'use client'

import { useState } from 'react'
import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { cyProjectLink, modules, type CyTool } from './cy-links.ts'
import styles from './start.module.css'

const toolIcons = {
  editor: 'M3 10h18v10H3zM3 6l17-3 1 4-17 3zM8 5l3 4m4-5 3 3',
  animation: 'M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  books: 'M12 6Q8 3 3 5v14q5-2 9 1 4-3 9-1V5q-5-2-9 1v14',
} as const

function ModuleList({ href }: { href: (tool: CyTool) => string }) {
  return (
    <nav aria-label="创作模块" className={styles.modules}>
      {modules.map(([tool, title]) => (
        <a key={tool} href={href(tool)}>
          <svg
            className={styles.icon}
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          >
            <path d={toolIcons[tool]} />
          </svg>
          <strong>{title}</strong>
          <span aria-hidden="true">↗</span>
        </a>
      ))}
    </nav>
  )
}

export function CyStart({ detail }: { detail: WorkbenchDetail }) {
  const [selection, setSelection] = useState<string>()
  const project = detail.projects.find((p) => p.id === selection) ?? detail.projects[0]
  if (!project)
    return (
      <section aria-label="CY 创作工作台" className={styles.empty}>
        暂无可用项目 <a href="/workbench">返回工作空间</a>
      </section>
    )
  const writable = project.canWrite && detail.canWrite
  const href = (tool: CyTool) => cyProjectLink(detail.workspace.id, project.id, tool)
  return (
    <section className={styles.start} aria-label="CY 创作工作台">
      <div className={styles.bar}>
        <label>
          当前项目
          <select value={project.id} onChange={(event) => setSelection(event.target.value)}>
            {detail.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <small>
          {writable ? '可编辑' : '只读'} · 版本 {project.version}
        </small>
        <a href={href('editor')}>{writable ? '进入剪辑' : '查看工程'}</a>
        <a href={href('history')}>历史成片</a>
        <a href={href('frame-jobs')}>取帧任务</a>
      </div>
      <ModuleList href={href} />
    </section>
  )
}
