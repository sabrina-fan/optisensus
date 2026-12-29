'use client'

import type { PromptEntryView } from '../../../lib/prompt-library-client.ts'
import { promptPageWindow } from './prompt-panel-utils.ts'
import type { PromptController } from './use-prompt-controller.ts'
import { PersonalPromptCopy } from './PersonalPromptCopy.tsx'
import styles from './PromptPanel.module.css'

function EntryActions({ entry, controller }: { entry: PromptEntryView; controller: PromptController }) {
  const busy = controller.entries.busy
  const category = controller.categories.categories.find((c) => c.code === entry.categoryCode)
  return (
    <div className={styles.actions}>
      <button
        type="button"
        className={styles.smallButton}
        aria-pressed={controller.selectedPrompt?.id === entry.id}
        data-testid="prompt-select"
        data-prompt-id={entry.id}
        onClick={() => controller.selectPrompt(entry)}
      >
        用于生成
      </button>
      {controller.canWrite && category && (
        <PersonalPromptCopy
          key={entry.version}
          entry={entry}
          category={category}
          workspaceId={controller.workspaceId}
        />
      )}
      {controller.canWrite && category && (category.sourceKind !== 'system' || controller.canManage) ? (
        <>
          <button
            type="button"
            className={styles.smallButton}
            data-testid="prompt-edit"
            data-prompt-id={entry.id}
            disabled={busy}
            onClick={() => {
              controller.setEditing(entry)
              controller.selectPrompt(entry)
            }}
          >
            编辑
          </button>
          <button
            type="button"
            className={styles.dangerButton}
            data-testid="prompt-delete"
            data-prompt-id={entry.id}
            disabled={busy}
            onClick={() => void controller.removePrompt(entry)}
          >
            删除
          </button>
        </>
      ) : null}
    </div>
  )
}

function EntryItem({ entry, controller }: { entry: PromptEntryView; controller: PromptController }) {
  const selected = controller.selectedPromptId === entry.id
  return (
    <li
      className={selected ? styles.entrySelected : styles.entry}
      data-testid="prompt-item"
      data-prompt-id={entry.id}
      data-selected={String(selected)}
      data-version={entry.version}
    >
      <div className={styles.entryHead}>
        <strong data-testid="prompt-item-title">{entry.title}</strong>
        <span className={styles.versionTag}>v{entry.version}</span>
        <span className={styles.statusTag} data-testid="prompt-item-source">
          {controller.categories.categories.some(
            (c) => c.code === entry.categoryCode && c.sourceKind === 'system',
          )
            ? '系统'
            : entry.sourceKind === 'external'
              ? entry.locallyEdited
                ? '外部 · 本地已改'
                : '外部来源'
              : '本地'}
        </span>
      </div>
      <p className={styles.entryText} data-testid="prompt-item-text">
        {entry.promptText}
      </p>
      <div className={styles.metaRow}>
        <span className={styles.codeTag} data-testid="prompt-item-category">
          {entry.categoryCode}
        </span>
        {entry.tags.map((tag) => (
          <span key={tag} className={styles.tag}>
            #{tag}
          </span>
        ))}
      </div>
      <EntryActions entry={entry} controller={controller} />
    </li>
  )
}

function PromptListPager({ controller }: { controller: PromptController }) {
  const { total, pageSize } = controller.entries.result
  const pageWindow = promptPageWindow(controller.filterApi.page, total, pageSize)
  if (!pageWindow.hasPrevious && !pageWindow.hasNext) return null
  return (
    <div className={styles.actions} data-testid="prompt-list-pager">
      <button
        type="button"
        className={styles.smallButton}
        data-testid="prompt-page-previous"
        disabled={!pageWindow.hasPrevious || controller.entries.loading}
        onClick={() => controller.filterApi.setPage(pageWindow.page - 1)}
      >
        上一页
      </button>
      <span data-testid="prompt-page-status">
        {pageWindow.page} / {pageWindow.pageCount}
      </span>
      <button
        type="button"
        className={styles.smallButton}
        data-testid="prompt-page-next"
        disabled={!pageWindow.hasNext || controller.entries.loading}
        onClick={() => controller.filterApi.setPage(pageWindow.page + 1)}
      >
        下一页
      </button>
    </div>
  )
}

export function PromptEntryList({ controller }: { controller: PromptController }) {
  const { items, total } = controller.entries.result
  return (
    <div className={styles.block} data-testid="prompt-list-block">
      <div className={styles.blockHead}>
        <h3>提示词列表</h3>
        <span className={styles.countBadge} data-testid="prompt-list-total">
          {total} 条 · 分类 {controller.entries.result.categories.join('、') || '无'}
        </span>
      </div>
      {controller.entries.loading ? (
        <p className={styles.empty} data-testid="prompt-list-loading">
          正在读取提示词…
        </p>
      ) : items.length === 0 ? (
        <p className={styles.empty} data-testid="prompt-list-empty">
          当前筛选下没有提示词，调整关键字、分类或标签筛选。
        </p>
      ) : (
        <ul className={styles.entryList} data-testid="prompt-list">
          {items.map((entry) => (
            <EntryItem key={entry.id} entry={entry} controller={controller} />
          ))}
        </ul>
      )}
      <PromptListPager controller={controller} />
    </div>
  )
}
