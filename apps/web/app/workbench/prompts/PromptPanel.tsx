'use client'

import { isManagerRole, type WorkbenchDetail } from '../../../lib/workbench-model.ts'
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
          系统分类由空间管理员维护，其他分类由成员协作。保存快照不会调用模型。生图时可从提示词库填入正文。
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
  return <WorkspacePrompts key={detail.workspace.id} detail={detail} />
}
function WorkspacePrompts({ detail }: { detail: WorkbenchDetail }) {
  const controller = usePromptController(detail.workspace.id, detail.canWrite, isManagerRole(detail.role))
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
