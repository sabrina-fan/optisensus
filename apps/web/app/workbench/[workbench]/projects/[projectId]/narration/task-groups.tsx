import { useState, type ReactNode } from 'react'
import group from './task-groups.module.css'
import studio from './rail.module.css'
import type { JmTaskSummary } from '../../../../../../lib/narration-types.ts'

function groupTasks(tasks: readonly JmTaskSummary[], expanded: ReadonlyMap<string, boolean>) {
  const days = new Map<string, JmTaskSummary[]>()
  for (const task of tasks) {
    const day = (task.createdAt || task.updatedAt || '').slice(0, 10) || '其他任务'
    const rows = days.get(day)
    if (rows) rows.push(task)
    else days.set(day, [task])
  }
  return [...days.keys()]
    .sort()
    .reverse()
    .map((day, index) => ({
      day,
      rows: days.get(day) ?? [],
      open: expanded.get(day) ?? index === 0,
    }))
}

function readDays(key: string) {
  const expanded = new Map<string, boolean>()
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '{}')
    if (saved && typeof saved === 'object') {
      for (const [day, open] of Object.entries(saved)) {
        if (typeof open === 'boolean') expanded.set(day, open)
      }
    }
  } catch {
    // 存储不可用或旧偏好损坏时，只展开首组。
  }
  return expanded
}

function saveDays(key: string, expanded: ReadonlyMap<string, boolean>) {
  try {
    localStorage.setItem(key, JSON.stringify(Object.fromEntries(expanded)))
  } catch {
    // 隐私模式或空间不足时仍允许在当前页面切换。
  }
}

type DayProps = {
  activeTaskId: string | null
  children: (task: JmTaskSummary) => ReactNode
}

function TaskDay({
  day,
  rows,
  open,
  activeTaskId,
  children,
  onToggle,
}: DayProps & {
  day: string
  rows: readonly JmTaskSummary[]
  open: boolean
  onToggle: () => void
}) {
  const current = rows.some((task) => task.id === activeTaskId)
  return (
    <div className={group.day}>
      <button
        type="button"
        className={group.heading}
        aria-expanded={open}
        data-current={current}
        onClick={onToggle}
      >
        <span>{day}</span>
        <span>
          {current ? '当前 · ' : ''}
          {rows.length}条
        </span>
      </button>
      <div hidden={!open}>
        <ul className={studio.list}>{rows.map(children)}</ul>
      </div>
    </div>
  )
}

export function TaskGroups({
  preferenceKey,
  tasks,
  activeTaskId,
  children,
}: DayProps & {
  preferenceKey: string
  tasks: readonly JmTaskSummary[]
}) {
  const [expanded, setExpanded] = useState(() => readDays(preferenceKey))
  const groups = groupTasks(tasks, expanded)
  const anyOpen = groups.some((g) => g.open)
  function toggle(days: string[], open: boolean) {
    const next = new Map(expanded)
    for (const day of days) next.set(day, open)
    setExpanded(next)
    saveDays(preferenceKey, next)
  }
  return (
    <div className={group.groups}>
      <button
        type="button"
        className={group.all}
        aria-label={anyOpen ? '全部折叠任务' : '全部展开任务'}
        onClick={() =>
          toggle(
            groups.map((g) => g.day),
            !anyOpen,
          )
        }
      >
        {anyOpen ? '全部折叠' : '全部展开'}
      </button>
      <div className={group.days} data-testid="narration-task-list">
        {groups.map(({ day, rows, open }) => (
          <TaskDay
            key={day}
            day={day}
            rows={rows}
            open={open}
            activeTaskId={activeTaskId}
            onToggle={() => toggle([day], !open)}
          >
            {children}
          </TaskDay>
        ))}
      </div>
    </div>
  )
}
