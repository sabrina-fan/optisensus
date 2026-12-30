'use client'

import { useMemo, useCallback, useState } from 'react'
import type { HistoryPage, HistoryAction, HistoryItem, HistoryView } from './generation-history-client.ts'
import type { GenerationHistoryState, HistoryDownload } from './use-generation-history.ts'
import styles from './generation-history.module.css'

const labels = { normal: '项目记录', hidden: '我隐藏的', trash: '项目回收站' }
const status = { succeeded: '已完成', failed: '失败', cancelled: '已取消', pending: '待核' }
const actions = { hide: '仅我隐藏', unhide: '恢复显示', trash: '移至回收站', restore: '恢复到项目' }
type Props = { history: GenerationHistoryState; canWrite: boolean }

function allowed(row: HistoryItem, view: HistoryView, manage: boolean, write: boolean): HistoryAction[] {
  if (view === 'trash') return ['restore']
  if (row.state === 'pending' || row.protectedReason === 'pending') return []
  const personal: HistoryAction[] = row.mine && write ? [view === 'normal' ? 'hide' : 'unhide'] : []
  if (manage && !row.protectedReason) personal.push('trash')
  return personal
}

function review(row: HistoryItem) {
  if (row.reviewAfter) {
    const date = new Date(row.reviewAfter)
    return Date.now() >= date.getTime() ? '保护期已满 · 待核' : '保护至 ' + date.toLocaleDateString('zh-CN')
  }
  if (row.protectedReason === 'referenced') return '素材已引用，禁止回收'
  if (row.protectedReason === 'pending' || row.state === 'pending') return '原单待核，已保护'
  return null
}

function Entry({
  row,
  history,
  selected,
  toggle,
}: {
  row: HistoryItem
  history: GenerationHistoryState
  selected: boolean
  toggle: (() => void) | undefined
}) {
  const protection = review(row)
  return (
    <article>
      <div className={styles.line}>
        {toggle && (
          <input
            type="checkbox"
            aria-label={'选择 ' + row.model + ' ' + row.createdAt}
            checked={selected}
            onChange={toggle}
            disabled={history.busy}
          />
        )}
        <strong>{row.model}</strong>
        <span>{status[row.state]}</span>
        <span>{row.mine ? '我的' : '项目成员'}</span>
        <time dateTime={row.createdAt}>{new Date(row.createdAt).toLocaleString('zh-CN')}</time>
      </div>
      {protection && <p>{protection}</p>}
      {row.outputs.map((file) => (
        <div key={JSON.stringify([file.assetId, file.versionId])} className={styles.file}>
          <span>
            {file.fileName} · {file.byteSize.toLocaleString('zh-CN')} 字节
          </span>
          {history.location.view === 'normal' && downloadable(row) && (
            <button
              type="button"
              disabled={history.busy}
              aria-label={'下载 ' + file.fileName}
              onClick={() => void history.run({ row, file })}
            >
              下载
            </button>
          )}
        </div>
      ))}
    </article>
  )
}

function Batch({
  history,
  options,
  selectable,
  selected,
  select,
}: {
  history: GenerationHistoryState
  options: (row: HistoryItem) => HistoryAction[]
  selectable: HistoryItem[]
  selected: HistoryItem[]
  select: (rows: HistoryItem[]) => void
}) {
  const { busy } = history
  function apply(action: HistoryAction) {
    if (
      action === 'trash' &&
      !window.confirm(
        '将所选 ' +
          selected.length +
          ' 条记录移至项目回收站？所有成员都将看不到这些记录。30 天后仅标记待核。',
      )
    )
      return
    void history.run({ action, rows: selected })
  }
  const available = (selected[0] ? options(selected[0]) : []).filter((action) =>
    selected.every((row) => options(row).includes(action)),
  )
  if (!selectable.length) return null
  return (
    <div className={styles.line}>
      <label>
        <input
          type="checkbox"
          checked={selected.length === selectable.length}
          disabled={busy}
          onChange={() => select(selected.length === selectable.length ? [] : selectable)}
        />{' '}
        全选本页可操作项
      </label>
      <span>已选 {selected.length}</span>
      {available.map((action) => (
        <button type="button" key={action} disabled={busy} onClick={() => apply(action)}>
          {actions[action]}
        </button>
      ))}
      {selected.length > 0 && !available.length && <span>请选择可执行同一操作的记录。</span>}
    </div>
  )
}

function downloadable(row: HistoryItem) {
  // 成品可读性由生成结果及逐件 transfer 授权决定。待核账单仍保护原单免于隐藏和回收。
  return row.state === 'succeeded' && row.outputs.length > 0
}

function FileChoices({
  files,
  picked,
  sent,
  busy,
  toggle,
}: {
  files: HistoryDownload[]
  picked: HistoryDownload[]
  sent: HistoryDownload[]
  busy: boolean
  toggle: (entry: HistoryDownload) => void
}) {
  return (
    <fieldset className={styles.picker} disabled={busy} aria-label="选择要下载的文件">
      {files.map((entry) => {
        const { row, file } = entry
        return (
          <label key={JSON.stringify([row.id, file.assetId, file.versionId])} className={styles.choice}>
            <input
              type="checkbox"
              aria-label={'下载 ' + file.fileName}
              checked={picked.includes(entry)}
              onChange={() => toggle(entry)}
            />
            <span>
              <strong>{file.fileName}</strong>
              {sent.includes(entry) && <small>已发起下载</small>}
              <small>
                {row.model} · {file.byteSize.toLocaleString('zh-CN')} 字节
              </small>
            </span>
          </label>
        )
      })}
    </fieldset>
  )
}

function DownloadPicker({
  history,
  items,
  selected,
  close,
}: {
  history: GenerationHistoryState
  items: HistoryItem[]
  selected: HistoryItem[]
  close: () => void
}) {
  const files = useMemo(
    () => items.filter(downloadable).flatMap((row) => row.outputs.map((file) => ({ row, file }))),
    [items],
  )
  const [picked, pick] = useState(() => files.filter((entry) => selected.includes(entry.row)))
  const remove = (entry: HistoryDownload) => pick((last) => last.filter((item) => item !== entry))
  const [sent, mark] = useState<HistoryDownload[]>([])
  function toggle(entry: HistoryDownload) {
    if (picked.includes(entry)) remove(entry)
    else pick((last) => [...last, entry])
  }
  function onSent(entry: HistoryDownload) {
    remove(entry)
    mark((last) => [...last, entry])
  }
  const all = picked.length === files.length
  function start() {
    const ordered = files.filter((entry) => picked.includes(entry))
    if (ordered.length) void history.run({ files: ordered, onSent })
  }
  return (
    <>
      <div className={styles.line}>
        <label>
          <input
            type="checkbox"
            disabled={history.busy}
            checked={all}
            onChange={() => pick(all ? [] : files)}
          />{' '}
          全选本页文件
        </label>
        <button type="button" disabled={history.busy || !picked.length} onClick={start}>
          下载所选（{picked.length}）
        </button>
        <button type="button" disabled={history.busy} onClick={close}>
          退出多选
        </button>
      </div>
      <p>逐件核对原文件。请允许浏览器下载多个文件。</p>
      <FileChoices files={files} busy={history.busy} sent={sent} picked={picked} toggle={toggle} />
    </>
  )
}

function PageLinks({ history, nextCursor }: { history: GenerationHistoryState; nextCursor: string | null }) {
  const {
    busy,
    move,
    location: { view, cursor },
  } = history
  return (
    <div className={styles.line}>
      {cursor && (
        <button type="button" disabled={busy} onClick={() => move({ view, cursor: null })}>
          回到首页
        </button>
      )}
      {nextCursor && (
        <button type="button" disabled={busy} onClick={() => move({ view, cursor: nextCursor })}>
          下一页
        </button>
      )}
    </div>
  )
}

function Records({ history, canWrite, page }: Props & { page: HistoryPage }) {
  const { items, canManage, nextCursor } = page
  const {
    busy,
    location: { view },
  } = history
  const options = useCallback(
    (row: HistoryItem) => allowed(row, view, canManage, canWrite || canManage),
    [view, canManage, canWrite],
  )
  const selectable = useMemo(() => items.filter((row) => options(row).length), [items, options])
  const [selected, select] = useState<HistoryItem[]>([])
  const [downloading, chooseDownloads] = useState(false)
  function toggle(row: HistoryItem) {
    select((last) => (last.includes(row) ? last.filter((item) => item !== row) : [...last, row]))
  }
  if (downloading)
    return (
      <DownloadPicker
        history={history}
        items={items}
        selected={selected}
        close={() => chooseDownloads(false)}
      />
    )
  return (
    <>
      {view === 'normal' && items.some(downloadable) && (
        <button type="button" className={styles.batch} disabled={busy} onClick={() => chooseDownloads(true)}>
          批量下载
        </button>
      )}
      <Batch
        history={history}
        options={options}
        selectable={selectable}
        selected={selected}
        select={select}
      />
      {!items.length && <p>本页暂无记录</p>}
      {items.map((row) => (
        <Entry
          key={row.id}
          row={row}
          history={history}
          selected={selected.includes(row)}
          toggle={options(row).length ? () => toggle(row) : undefined}
        />
      ))}
      <PageLinks history={history} nextCursor={nextCursor} />
    </>
  )
}

export function GenerationHistory({ history, canWrite }: Props) {
  const {
    current,
    busy,
    location: { view },
    refresh,
    move,
  } = history
  const page = current?.page
  const views: HistoryView[] = page?.canManage ? ['normal', 'hidden', 'trash'] : ['normal', 'hidden']
  return (
    <section className={styles.panel} aria-label="项目生成历史">
      <div className={styles.line}>
        <h2>项目生成历史</h2>
        <button type="button" disabled={busy} onClick={refresh}>
          刷新历史
        </button>
      </div>
      <div className={styles.line}>
        {views.map((value) => (
          <button
            type="button"
            key={value}
            aria-pressed={value === view}
            disabled={busy}
            onClick={() => move({ view: value, cursor: null })}
          >
            {labels[value]}
          </button>
        ))}
      </div>
      <p>
        {view === 'trash'
          ? '回收后全员不可见。保护期 30 天，届满仅标记待核，不自动清除。恢复后保留各自的隐藏设置。'
          : '隐藏只影响自己，不改变原单、账单或项目素材。'}
      </p>
      <span role="status">{current?.feedback || (!page ? '正在核对生成历史…' : '')}</span>
      {page && <Records history={history} canWrite={canWrite} page={page} />}
    </section>
  )
}
