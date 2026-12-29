'use client'

import { useState, useEffect, useRef, useId } from 'react'
import { listPromptEntries, type PromptListResult } from '../../../lib/prompt-library-client.ts'
import styles from './PromptPanel.module.css'

type Props = { workspaceId: string; disabled: boolean; onSelect: (text: string) => void }

function usePickerSearch(workspaceId: string) {
  const [query, setQuery] = useState({ keyword: '', category: '', page: 1 })
  const [result, setResult] = useState<PromptListResult>()
  const [categories, setCategories] = useState<readonly string[]>([])
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    listPromptEntries(workspaceId, { ...query, pageSize: 5 }).then(
      (value) => {
        if (!live) return
        setResult(value)
        setCategories((previous) =>
          query.category || query.keyword
            ? [...new Set([...previous, ...value.categories])]
            : value.categories,
        )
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
  return { query, result, failed, search, categories }
}

function PickerList({ workspaceId, disabled, onSelect }: Props) {
  const { query, result, failed, search, categories } = usePickerSearch(workspaceId)
  const input = useRef<HTMLInputElement>(null)
  function retry() {
    input.current?.focus()
    search({ ...query })
  }
  useEffect(() => {
    input.current?.focus()
  }, [])
  return (
    <div className={styles.block} data-testid="prompt-picker">
      <p className={styles.hint}>只替换正文，不会生成 · Esc 返回</p>
      <div className={styles.inlineForm}>
        <input
          className={styles.input}
          ref={input}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault()
              event.stopPropagation()
            }
          }}
          placeholder="搜索标题或正文"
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
          {categories.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </select>
      </div>
      {failed ? (
        <button type="button" className={styles.dangerButton} onClick={retry}>
          读取失败，重试
        </button>
      ) : !result ? (
        <span role="status">读取中…</span>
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
      {result.items.length === 0 && (
        <p className={styles.empty} role="status">
          没有符合条件的提示词
        </p>
      )}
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
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()
  function close() {
    setOpen(false)
    trigger.current?.focus()
  }
  return (
    <div
      className={styles.picker}
      onKeyDown={(event) => {
        if (!open || event.key !== 'Escape' || event.nativeEvent.isComposing) return
        event.preventDefault()
        event.stopPropagation()
        close()
      }}
    >
      <button
        type="button"
        className={styles.smallButton}
        disabled={props.disabled}
        ref={trigger}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => (open ? close() : setOpen(true))}
      >
        {open ? '收起提示词库' : '从提示词库选择'}
      </button>
      {open && (
        <div id={id}>
          <PickerList
            {...props}
            onSelect={(text) => {
              props.onSelect(text)
              close()
            }}
          />
        </div>
      )}
    </div>
  )
}
