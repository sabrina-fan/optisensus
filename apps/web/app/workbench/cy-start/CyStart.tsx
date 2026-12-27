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
      {modules.map(([tool, title, description], index) => (
        <a key={tool} href={href(tool)}>
          <span className={styles.number} aria-hidden="true">
            0{index + 1}
          </span>
          <span className={styles.landscape} aria-hidden="true" />
          <span>
            <strong>{title}</strong>
            <small>{description}</small>
          </span>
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
          <span aria-hidden="true">↗</span>
        </a>
      ))}
    </nav>
  )
}

export function CyStart({ detail }: { detail: WorkbenchDetail }) {
  const [selection, setSelection] = useState<{ workspace: string; id: string }>()
  if (detail.workbench !== 'cy') return null
  const workspace = detail.workspace.id
  const projects = [...detail.projects].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
  const project =
    projects.find((p) => selection?.workspace === workspace && selection.id === p.id) ?? projects[0]
  const href = (tool: CyTool) => (project ? cyProjectLink(workspace, project.id, tool) : '')
  return (
    <section className={styles.start} aria-label="CY 创作工作台">
      <div className={styles.header}>
        <div>
          <p>CY · STUDIO　—　创作工作台</p>
          <h2>
            把素材，<em>剪成</em>作品。
          </h2>
        </div>
        {project && (
          <div className={styles.actions}>
            <a href={href('history')}>历史成片</a>
            <a href={href('frame-jobs')}>取帧任务</a>
          </div>
        )}
      </div>
      {project ? (
        <div className={styles.grid}>
          <div className={styles.cover}>
            <label>
              当前项目
              <select
                value={project.id}
                onChange={(event) => setSelection({ workspace, id: event.target.value })}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <div className={styles.caption}>
              <small>
                {project.canWrite && detail.canWrite ? '可编辑' : '只读'}　·　版本 {project.version}
              </small>
              <strong>{project.name}</strong>
              <a href={href('editor')}>{project.canWrite && detail.canWrite ? '进入剪辑' : '查看工程'} →</a>
            </div>
          </div>
          <ModuleList href={href} />
        </div>
      ) : (
        <div className={styles.empty}>
          <strong>暂无可用项目</strong>
          <p>建立项目后即可使用工程剪辑、代码动画和图书剪辑。</p>
          <a href="/workbench">返回工作空间</a>
        </div>
      )}
    </section>
  )
}
