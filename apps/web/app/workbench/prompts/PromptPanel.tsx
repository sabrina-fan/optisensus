'use client'

import { canConfigure, type WorkbenchDetail } from '../../../lib/workbench-model.ts'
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
        <h2>提示词库</h2>
        {!controller.canWrite && <span className={styles.hint}>只读</span>}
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
  const controller = usePromptController(detail.workspace.id, detail.canWrite, canConfigure(detail))
  return (
    <section
      className={styles.panel}
      data-testid="prompt-panel"
      data-workspace-id={detail.workspace.id}
      data-can-write={String(detail.canWrite)}
    >
      <PromptPanelHeader controller={controller} />
      <nav aria-label="提示词库快捷操作" className={styles.jump}>
        <a href="#prompt-categories">分类</a>
        {controller.canWrite && <a href="#prompt-editor">编写提示词</a>}
        <a href="#prompt-history">查看快照</a>
      </nav>
      <PromptNoticeBar controller={controller} />
      <div className={styles.layout}>
        <div className={styles.column}>
          <PromptSearchBar controller={controller} />
          <PromptEntryList controller={controller} />
          <PromptCategoryBar controller={controller} />
        </div>
        <div className={styles.column}>
          <div hidden={!controller.canWrite}>
            <PromptEntryForm controller={controller} />
            <details className={styles.snapshot} open={Boolean(controller.selectedPrompt)}>
              <summary>保存参数快照</summary>
              <PromptGenerationPanel controller={controller} />
            </details>
          </div>
          <PromptReferencePanel controller={controller} />
        </div>
      </div>
    </section>
  )
}
