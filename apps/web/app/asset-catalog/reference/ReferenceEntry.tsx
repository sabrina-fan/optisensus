'use client'

import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react'
import { createIntent, list } from '../../../lib/asset-catalog-client.ts'
import type { CatalogEntry, CatalogScope } from '../../../lib/asset-catalog-types.ts'
import {
  canAttachMedia,
  localMinute,
  readReference,
  referenceDraft,
  referenceFields,
  saveReference,
  type ReferenceDetail,
} from '../../../lib/reference-entry-client.ts'

type Props = { projectId: string; api: CatalogScope; id: string; canWrite: boolean }

function Media({ api }: { api: CatalogScope }) {
  const [media, set] = useState<CatalogEntry[]>([])
  const [error, report] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    void list(api.workspaceId, api.workbench, controller.signal).then((result) => {
      if (controller.signal.aborted) return
      if (!result.ok) {
        report(result.message)
        return
      }
      report('')
      set(result.data.entries.filter(canAttachMedia))
    })
    return () => controller.abort()
  }, [api, attempt])
  return (
    <>
      <label>
        关联媒体
        <select name="mediaEntryId">
          <option value="">不关联媒体</option>
          {media.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </select>
      </label>
      <p>
        {error ? (
          <>
            {error}{' '}
            <button type="button" onClick={() => retry(attempt + 1)}>
              重试
            </button>
          </>
        ) : (
          '如需添加文件，请先在个人库另存本人上传的项目素材。'
        )}
      </p>
    </>
  )
}

function Fields({ api, busy }: { api: CatalogScope; busy: boolean }) {
  const date = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (date.current && !date.current.value) date.current.value = localMinute(new Date())
  }, [])
  return (
    <>
      <fieldset disabled={busy}>
        <legend>资料来源</legend>
        <label>
          标题
          <input name="title" maxLength={200} required />
        </label>
        <label>
          来源名称
          <input name="sourceLabel" placeholder="账号、作者或采集方" maxLength={120} required />
        </label>
        <label>
          采集时间
          <input ref={date} type="datetime-local" name="collectedAt" required />
        </label>
        <label>
          用途
          <select name="usage">
            <option value="reference">仅作参考</option>
            <option value="analysis">允许主动分析</option>
          </select>
        </label>
        <p>手动登记的资料标记为待核实。保存不会访问外站或启动分析。</p>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>原始资料</legend>
        <p>文案、链接和本人上传的图片或视频至少选一项。原件仅自己可见。</p>
        <label className="wide">
          原始文案
          <textarea rows={3} name="text" maxLength={20000} />
        </label>
        <label>
          来源链接
          <input name="sourceUrl" type="url" placeholder="https://" maxLength={2048} />
        </label>
        <Media api={api} />
      </fieldset>
      <fieldset disabled={busy}>
        <legend>分享范围</legend>
        <label className="wide">
          分析摘要
          <textarea name="summary" rows={2} maxLength={2000} required />
        </label>
        <label className="check">
          <input type="checkbox" name="share" />
          允许发布摘要
        </label>
        <p>保存后仍为私有。另行发布时，摘要和来源名称对平台用户可见。</p>
      </fieldset>
    </>
  )
}

function Registration({ api }: { api: CatalogScope }) {
  const [intent] = useState(createIntent)
  const active = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, report] = useState('')
  useEffect(() => () => active.current?.abort(), [])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    report('')
    const data = referenceDraft(new FormData(event.currentTarget), intent)
    const result = await saveReference(api, data, controller.signal)
    if (controller.signal.aborted) return
    if (result.ok) {
      const address = new URL(location.href)
      address.searchParams.set('id', result.data.id)
      location.replace(address.href)
      return
    }
    active.current = null
    report(result.message)
    setBusy(false)
  }
  return (
    <form onSubmit={(event) => void submit(event)}>
      <Fields api={api} busy={busy} />
      <div role="status">{error}</div>
      <button type="submit" disabled={busy}>
        {busy ? '正在保存…' : '存入个人库'}
      </button>
    </form>
  )
}

function Detail({ api, id, projectId }: Pick<Props, 'api' | 'id' | 'projectId'>) {
  const [record, set] = useState<ReferenceDetail>()
  const [error, report] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    void readReference(api, id, controller.signal).then((result) => {
      if (controller.signal.aborted) return
      if (result.ok) set(result.data)
      else report(result.message)
    })
    return () => controller.abort()
  }, [api, id, attempt])
  if (!record)
    return (
      <div role="status">
        {error ? (
          <>
            {error} <button onClick={() => retry(attempt + 1)}>重试</button>
          </>
        ) : (
          '正在读取资料…'
        )}
      </div>
    )
  const params = new URLSearchParams({ ...api, id })
  if (projectId) params.set('projectId', projectId)
  return (
    <>
      <h1>{record.title}</h1>
      {record.usage === 'analysis' && <a href={'/asset-catalog/analyze?' + params}>分析对标资料</a>}
      <div role="status">已存入个人库</div>
      <dl>
        {referenceFields(record).map(([label, value]) => (
          <Fragment key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </Fragment>
        ))}
      </dl>
    </>
  )
}

export function ReferenceEntry({ api, id, canWrite, projectId }: Props) {
  const back = '/asset-catalog?' + new URLSearchParams(api)
  return (
    <main className="ref-entry">
      <nav>
        <a href={back}>返回个人库</a>
        {!id && canWrite && (
          <a href={'/asset-catalog/reference-batch?' + new URLSearchParams(api)}>批量导入对标资料</a>
        )}
      </nav>
      {id ? (
        <Detail projectId={projectId} key={id} api={api} id={id} />
      ) : (
        <>
          <h1>登记对标资料</h1>
          {canWrite ? <Registration api={api} /> : <p>当前工作台只读，无法登记资料。</p>}
        </>
      )}
    </main>
  )
}
