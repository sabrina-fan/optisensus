'use client'
import { useEffect, useState, useRef, type FormEvent } from 'react'
import { publish, withdraw, collect, read } from '../../lib/asset-catalog-client.ts'
import type { CatalogEntry } from '../../lib/asset-catalog-types.ts'
import type { Tools } from './Actions.tsx'
type Props = { item: CatalogEntry; tools: Tools }

function Download({ item, tools }: Props) {
  const [grant, set] = useState<{ url: string; expiresAt: string }>()
  const [error, fail] = useState('')
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  async function issue() {
    active.current?.abort()
    const controller = new AbortController()
    active.current = controller
    set(undefined)
    fail('')
    const result = await read(tools.api, item.id, crypto.randomUUID(), controller.signal)
    if (controller.signal.aborted) return
    if (result.ok) set(result.data)
    else fail(result.message)
  }
  return (
    <>
      <button onClick={() => void issue()}>获取下载授权</button>
      {error && <span>{error}</span>}
      {grant && (
        <span>
          <a href={grant.url} target="_blank" rel="noreferrer">
            下载文件
          </a>{' '}
          有效至 {new Date(grant.expiresAt).toLocaleTimeString()}
        </span>
      )}
    </>
  )
}
function Declaration({ item, tools }: Props) {
  const [open, show] = useState(false)
  const [approved, agree] = useState(false)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!item.version || !approved) return
    const form = new FormData(event.currentTarget)
    const title = form.get('title')
    const description = form.get('description')
    if (typeof title !== 'string' || typeof description !== 'string') return
    const data = {
      version: item.version,
      title,
      description,
      declareRights: approved,
      download: form.has('download'),
    }
    void tools.run(
      [item.id, data],
      (requestId, signal) => publish(tools.api, item.id, { ...data, requestId }, signal),
      '已发布到平台公共库',
    )
  }
  if (!open) return <button onClick={() => show(true)}>发布到平台公共库</button>
  return (
    <form onSubmit={submit}>
      <small>来源：{item.sourceLabel ?? '本人上传'}</small>
      <small>版本：{item.version}</small>
      <label>
        公开标题
        <input type="text" name="title" defaultValue={item.title} />
      </label>
      <label>
        公开说明
        <input type="text" name="description" />
      </label>
      {!item.isReference && (
        <label>
          允许下载
          <input type="checkbox" name="download" />
        </label>
      )}
      <label>
        我有权公开此版本
        <input type="checkbox" checked={approved} onChange={(e) => agree(e.target.checked)} />
      </label>
      <button disabled={!approved}>确认发布</button>
    </form>
  )
}
export function Publication({ item, tools }: Props) {
  const { api, run } = tools
  const id = item.publishedId || (item.mine && item.public ? item.id : null)
  function revoke() {
    if (id) void run(['withdraw', id], (key, signal) => withdraw(api, id, key, signal), '已撤回发布')
  }
  function add() {
    void run(
      ['collect', item.id],
      (key, signal) => collect(api, item.id, key, signal),
      '已收藏到个人库',
      false,
    )
  }
  if (!api.canWrite) return null
  if (id) return <button onClick={revoke}>撤回发布</button>
  if (item.public && !item.mine) return <button onClick={add}>加入个人库</button>
  if (item.canPublish) return <Declaration item={item} tools={tools} />
  return null
}
export function PublicOptions({ item, tools }: Props) {
  return (
    <>
      {item.description && <p>{item.description}</p>}
      {item.rights?.download && <Download item={item} tools={tools} />}
      <Publication item={item} tools={tools} />
    </>
  )
}
