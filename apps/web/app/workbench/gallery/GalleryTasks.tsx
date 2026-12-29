'use client'

import css from './styles.module.css'
import parts from '../CatalogParts.module.css'
import type {
  GalleryClipView,
  GalleryEntryView,
  GalleryTaskPayload,
  GalleryTaskSummaryView,
  GalleryTaskView,
  GalleryTemplateView,
} from '../../../lib/gallery-model.ts'
import { GalleryTaskForm } from './GalleryTaskForm.tsx'
import { GalleryTaskResult } from './GalleryTaskResult.tsx'

export function GalleryTasks({
  entries,
  clips,
  templates,
  tasks,
  selectedTask,
  canWrite,
  busyKey,
  onCreate,
  onOpen,
}: {
  entries: readonly GalleryEntryView[]
  clips: readonly GalleryClipView[]
  templates: readonly GalleryTemplateView[]
  tasks: readonly GalleryTaskSummaryView[]
  selectedTask: GalleryTaskView | undefined
  canWrite: boolean
  busyKey: string | undefined
  onCreate: (payload: GalleryTaskPayload) => Promise<void>
  onOpen: (taskId: string) => Promise<void>
}) {
  return (
    <section className={css.section} data-testid="gallery-tasks-section">
      <div className={parts.sectionHead}>
        <div>
          <h3>同批风格任务</h3>
          <p className={parts.hint}>同一批可分别绑定图鉴参考、图鉴风格或历史成片，并逐条回读。</p>
        </div>
      </div>
      <GalleryTaskForm
        entries={entries}
        clips={clips}
        templates={templates}
        canWrite={canWrite}
        busyKey={busyKey}
        onCreate={onCreate}
      />
      <GalleryTaskResult tasks={tasks} selectedTask={selectedTask} busyKey={busyKey} onOpen={onOpen} />
    </section>
  )
}
