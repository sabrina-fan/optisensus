'use client'

import { useState } from 'react'
import type {
  StudioBookDetail,
  StudioBookSettings as Changes,
} from '../../../../../../lib/book-studio-client.ts'
import type { StudioRun } from './useBookStudio.ts'
import type { useStudioShelf } from './useBookStudioShelf.ts'
import styles from './book-studio.module.css'
import shelfStyles from './shelf.module.css'

type Props = {
  book: StudioBookDetail
  canWrite: boolean
  shelf: ReturnType<typeof useStudioShelf>
  run: StudioRun
}

function values(book: StudioBookDetail) {
  return {
    title: book.title,
    coverPage: String(book.coverPage ?? 1),
    keywords: book.keywords.join('，'),
    dailyEnabled: book.dailyEnabled ?? false,
    dailyTime: book.dailyTime ?? '08:00',
  }
}
type Fields = ReturnType<typeof values>

function changes(original: Fields, input: Fields) {
  const result: Changes = {}
  if (input.title.trim() !== original.title) result.title = input.title.trim()
  if (input.coverPage !== original.coverPage) result.coverPage = Number(input.coverPage)
  if (input.dailyEnabled !== original.dailyEnabled) result.dailyEnabled = input.dailyEnabled
  if (input.dailyTime !== original.dailyTime) result.dailyTime = input.dailyTime
  if (input.keywords !== original.keywords)
    result.keywords = input.keywords.split(/[,，]/u).map((word) => word.trim())
  return result
}

function validate(patch: Changes, count: number) {
  const errors: Partial<Record<keyof Fields, string>> = {}
  if (patch.title === '') errors.title = '请输入书名'
  const page = patch.coverPage
  if (page !== undefined && (!Number.isInteger(page) || page < 1 || page > count))
    errors.coverPage = '请输入 1 至 ' + count + ' 的整数页码'
  if (patch.dailyTime === '') errors.dailyTime = '请选择有效时间'
  if (
    patch.keywords &&
    (patch.keywords.length > 8 || patch.keywords.some((word) => !word || String(word).length > 100))
  )
    errors.keywords = '请填写 1 至 8 个关键词，每个不超过 100 字'
  return errors
}

function SettingsFields({
  input,
  setInput,
  errors,
  busy,
}: {
  input: Fields
  setInput: (fields: Fields) => void
  errors: ReturnType<typeof validate>
  busy: boolean
}) {
  function field(name: Exclude<keyof Fields, 'dailyEnabled'>, label: string, type = 'text') {
    return (
      <label className={styles.field}>
        <span>{label}</span>
        <input
          aria-label={label}
          type={type}
          value={input[name]}
          maxLength={name === 'title' ? 180 : undefined}
          aria-invalid={Boolean(errors[name])}
          onChange={(event) => setInput({ ...input, [name]: event.target.value })}
        />
        {errors[name] && <span role="alert">{errors[name]}</span>}
      </label>
    )
  }
  return (
    <fieldset disabled={busy}>
      {field('title', '书名')}
      {field('coverPage', '封面页', 'number')}
      {field('keywords', '关键词（用逗号分隔）')}
      {field('dailyTime', '每日时间', 'time')}
      <label>
        <input
          type="checkbox"
          checked={input.dailyEnabled}
          onChange={(e) => setInput({ ...input, dailyEnabled: e.target.checked })}
        />{' '}
        每日启用
      </label>
    </fieldset>
  )
}

function Editor({ book, shelf, run, close }: Omit<Props, 'canWrite'> & { close: () => void }) {
  const [input, setInput] = useState(() => values(book))
  const patch = changes(values(book), input)
  const errors = validate(patch, book.pageCount)
  const busy = shelf.busy !== null
  const disabled = busy || !Object.keys(patch).length || Boolean(Object.keys(errors).length)
  function save() {
    if (disabled) return
    void run(
      'settings',
      async () => {
        const detail = await shelf.configure(book, patch)
        close()
        return detail
      },
      '图书设置已保存。',
    )
  }
  async function reload() {
    if (await shelf.loadBook(book.id, 'book')) close()
  }
  return (
    <form
      className={shelfStyles.settings}
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <SettingsFields input={input} setInput={setInput} errors={errors} busy={busy} />
      <div className={shelfStyles.actions}>
        <button type="submit" className="os-button os-button--primary" disabled={disabled}>
          {shelf.busy === 'settings' ? '保存中…' : '保存设置'}
        </button>
        <button type="button" className={styles.smallButton} disabled={busy} onClick={close}>
          取消
        </button>
        <button type="button" className={styles.smallButton} disabled={busy} onClick={() => void reload()}>
          重新加载
        </button>
      </div>
    </form>
  )
}

export function StudioBookSettings({ book, canWrite, shelf, run }: Props) {
  const [original, setOriginal] = useState<StudioBookDetail | null>(null)
  if (original && canWrite)
    return <Editor book={original} shelf={shelf} run={run} close={() => setOriginal(null)} />
  return (
    <div className={shelfStyles.actions}>
      {canWrite && (
        <button
          type="button"
          className={styles.smallButton}
          disabled={shelf.busy !== null}
          onClick={() => {
            shelf.setNotice(null)
            setOriginal(book)
          }}
        >
          编辑图书资料
        </button>
      )}
      <span>封面第 {book.coverPage ?? 1} 页</span>
      <span>{book.dailyEnabled ? '每日 ' + book.dailyTime : '每日已关闭'}</span>
      <span>{book.keywords.join(' · ')}</span>
    </div>
  )
}
