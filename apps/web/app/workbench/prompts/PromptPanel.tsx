'use client'

import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { PromptCategoryBar } from './PromptCategoryBar.tsx'
import { PromptEntryForm } from './PromptEntryForm.tsx'
import { PromptEntryList } from './PromptEntryList.tsx'
import { PromptGenerationPanel } from './PromptGenerationPanel.tsx'
import { PromptReferencePanel } from './PromptReferencePanel.tsx'
import { PromptSearchBar } from './PromptSearchBar.tsx'
import { usePromptController } from './use-prompt-controller.ts'
import styles from './PromptPanel.module.css'

function PromptPanelHeader({ controller }: { controller: ReturnType<typeof usePromptController> }) {
  return (
    <div className={styles.header}>
      <div>
        <p className={styles.eyebrow}>INFINITE CANVAS · 提示词库</p>
        <h2>提示词分类、检索与生成快照</h2>
        <p className={styles.hint}>
          按分类查找并引用提示词；生成时保存当时的文本与参数快照，后续编辑或删除条目不改变已保存的生成参数。
        </p>
      </div>
      <span className={styles.countBadge} data-testid="prompt-summary">
        {controller.entries.result.total} 条提示词 · {controller.references.references.length} 份快照
      </span>
    </div>
  )
}

function PromptNoticeBar({ controller }: { controller: ReturnType<typeof usePromptController> }) {
  const notice = controller.notice
  if (!notice) return null
  return (
    <p
      className={notice.tone === 'error' ? styles.noticeError : styles.noticeOk}
      data-testid="prompt-notice"
      data-tone={notice.tone}
      role={notice.tone === 'error' ? 'alert' : 'status'}
    >
      {notice.text}
    </p>
  )
}

export function PromptPanel({ detail }: { detail: WorkbenchDetail }) {
  const controller = usePromptController(detail.workspace.id, detail.canWrite)
  return (
    <section
      className={styles.panel}
      data-testid="prompt-panel"
      data-workspace-id={detail.workspace.id}
      data-can-write={String(detail.canWrite)}
    >
      <PromptPanelHeader controller={controller} />
      <PromptNoticeBar controller={controller} />
      <div className={styles.layout}>
        <div className={styles.column}>
          <PromptCategoryBar controller={controller} />
          <PromptSearchBar controller={controller} />
          <PromptEntryList controller={controller} />
        </div>
        <div className={styles.column}>
          <PromptEntryForm controller={controller} />
          <PromptGenerationPanel controller={controller} />
          <PromptReferencePanel controller={controller} />
        </div>
      </div>
    </section>
  )
}
