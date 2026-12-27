'use client'

import { useState, useEffect } from 'react'
import { listPromptEntries, type PromptListResult } from '../../../lib/prompt-library-client.ts'
import styles from './PromptPanel.module.css'

type Props = { workspaceId: string; disabled: boolean; onSelect: (text: string) => void }

function usePickerSearch(workspaceId: string) {
  const [query, setQuery] = useState({ keyword: '', category: '', page: 1 })
  const [result, setResult] = useState<PromptListResult>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    listPromptEntries(workspaceId, { ...query, pageSize: 5 }).then(
      (value) => {
        if (live) setResult(value)
      },
      () => {
        if (live) setFailed(true)
      },
    )
    return () => {
      live = false
    }
  }, [workspaceId, query])
  function search(next: typeof query) {
    setResult(undefined)
    setFailed(false)
    setQuery(next)
  }
  return { query, result, failed, search }
}

function PickerList({ workspaceId, disabled, onSelect }: Props) {
  const { query, result, failed, search } = usePickerSearch(workspaceId)
  return (
    <div className={styles.block} data-testid="prompt-picker">
      <p className={styles.hint}>填入将替换当前正文，不会自动生成。</p>
      <div className={styles.inlineForm}>
        <input
          className={styles.input}
          placeholder="搜索提示词"
          aria-label="搜索提示词"
          value={query.keyword}
          onChange={(e) => search({ ...query, keyword: e.target.value, page: 1 })}
        />
        <select
          className={styles.input}
          aria-label="筛选分类"
          value={query.category}
          onChange={(e) => search({ ...query, category: e.target.value, page: 1 })}
        >
          <option value="">全部分类</option>
          {result?.categories.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </select>
      </div>
      {failed ? (
        <button type="button" onClick={() => search({ ...query })}>
          读取失败，重试
        </button>
      ) : !result ? (
        <span>读取中…</span>
      ) : (
        <PickerResults
          result={result}
          disabled={disabled}
          onSelect={onSelect}
          go={(page) => search({ ...query, page })}
        />
      )}
    </div>
  )
}

function PickerResults({
  result,
  disabled,
  onSelect,
  go,
}: Omit<Props, 'workspaceId'> & { result: PromptListResult; go: (page: number) => void }) {
  return (
    <>
      {result.items.length === 0 && <span>没有符合条件的提示词</span>}
      {result.items.map((entry) => (
        <div key={entry.id} className={styles.entry}>
          <strong>
            {entry.title} · {entry.categoryCode} · v{entry.version}
          </strong>
          <p className={styles.entryText}>{entry.promptText}</p>
          <button
            type="button"
            className={styles.smallButton}
            disabled={disabled}
            onClick={() => onSelect(entry.promptText)}
          >
            填入提示词
          </button>
        </div>
      ))}
      <div className={styles.actions}>
        {result.page > 1 && (
          <button type="button" className={styles.smallButton} onClick={() => go(result.page - 1)}>
            上一页
          </button>
        )}
        {result.page * result.pageSize < result.total && (
          <button type="button" className={styles.smallButton} onClick={() => go(result.page + 1)}>
            下一页
          </button>
        )}
      </div>
    </>
  )
}

export function PromptPicker(props: Props) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <button
        type="button"
        className={styles.smallButton}
        disabled={props.disabled}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? '收起提示词库' : '从提示词库选择'}
      </button>
      {open && (
        <PickerList
          {...props}
          onSelect={(text) => {
            props.onSelect(text)
            setOpen(false)
          }}
        />
      )}
    </div>
  )
}
