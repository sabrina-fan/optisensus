'use client'
import { ActionButton, usePendingActions } from '@optisensus/ui'
import { referencePreview, sourceLabel, variants } from './style-access.ts'
import { StyleBrowser, normalized } from './StyleBrowser.tsx'
import { useState, useMemo, useEffect, useRef, type ReactNode } from 'react'
import { bundleClient, type BundleSummary, type BundleResource } from '../../../lib/bundles.ts'
import { projectEditorHref } from '../../../lib/editor-delivery-model.ts'
import styles from './cy-bundle.module.css'

type Action = {
  secondary?: boolean
  label: string
  apply: (item: BundleResource) => Promise<string>
  disabled?: boolean
}
type Props = {
  workspaceId: string
  kind: 'cy-style' | 'cy-sound' | 'cy-guide'
  projectId?: string
  disabled?: boolean
  controls?: ReactNode
  links?: (item: BundleResource) => ReactNode
  actions?: (item: BundleResource) => Action[]
}
const labels = { 'cy-style': '随包风格', 'cy-sound': '随包声音', 'cy-guide': '选镜分类说明' }
const kinds: Record<string, string> = {
  style: '风格',
  effect: '效果',
  engine: '动画工具',
  reference: '参考',
}
const origins: Record<string, string> = {
  illustration: '示意',
  source: '原库',
  catalog: '图鉴',
  native: '原生',
  official: '官方',
  adapted: '旧版近似演示',
  'hub-example': '本地演示',
}
function text(v: unknown) {
  return typeof v === 'string' ? v : ''
}
function StyleMeta({ item }: { item: BundleResource }) {
  const p = item.payload
  const refs = p.attachments as Record<string, unknown[]> | undefined
  return (
    <>
      <small>
        {p.editable === true ? '可编辑排版 · ' + text(p.template) : '静态图鉴'}
        {text(p.implementation) && ' · 适配 ' + text(p.implementation)}
        {text(p.effect) &&
          ' · 片段 ' + text(p.effect) + ' ' + Number(p.minSeconds) + '–' + Number(p.maxSeconds) + ' 秒'}
      </small>
      {refs && (
        <small>
          来源 {refs.source?.length ?? 0} · 说明文件 {refs.guide?.length ?? 0} · 不执行原包脚本
        </small>
      )}
    </>
  )
}
function StyleArtwork({ item, workspaceId }: { item: BundleResource; workspaceId: string }) {
  const p = item.payload
  const url = (key: string) => bundleClient(workspaceId, 'cy').mediaURL(item.id, key)
  const has = (key: string) => item.media.some((m) => m.key === key)

  return (
    <>
      <span>
        {[sourceLabel(p.library), kinds[text(p.kind)], text(p.family), variants(p)]
          .filter(Boolean)
          .join(' · ')}
        {!has('preview') && ' · 不可参考'}
      </span>
      {p.library === 'hub' && typeof p.color === 'string' && /^#[a-f0-9]{6}$/iu.test(p.color) && (
        <div className={styles.palette} style={{ borderColor: p.color }}>
          {item.title}
        </div>
      )}
      {has('poster') && (
        <figure>
          <img src={url('poster')} alt={item.title} />
          <figcaption>{origins[text(p.coverSource)]}封面</figcaption>
        </figure>
      )}
      {has('preview') && (
        <figure>
          <video
            playsInline
            controls
            preload="metadata"
            poster={has('poster') ? url('poster') : undefined}
            src={url('preview')}
          />
          <figcaption>
            {origins[text(p.previewSource)] ?? '来源未知'}样片 ·{' '}
            {referencePreview(item) ? '可作参考' : '仅演示 · 不可参考'}
          </figcaption>
        </figure>
      )}
      <details>
        <summary>风格说明与参数</summary>
        <p>{text(p.note)}</p>
        <StyleMeta item={item} />
      </details>
    </>
  )
}
function Details({ item, workspaceId }: { item: BundleResource; workspaceId: string }) {
  const p = item.payload
  const url = (key: string) => bundleClient(workspaceId, 'cy').mediaURL(item.id, key)
  const has = (key: string) => item.media.some((m) => m.key === key)

  return (
    <>
      <strong>
        {item.title} · v{item.version}
      </strong>
      <small>{item.key} · 工作台共享</small>
      {item.kind === 'cy-style' && <StyleArtwork item={item} workspaceId={workspaceId} />}
      {item.kind === 'cy-sound' && (
        <>
          <span>
            {text(p.author)} · {text(p.license)} · 动作音效
          </span>
          <small>{text(p.source)}</small>
          {p.license === 'CC0-1.0' && has('audio') && <audio controls preload="none" src={url('audio')} />}
        </>
      )}
      {Array.isArray(p.categories) && <strong>{p.categories.map(text).join(' · ')}</strong>}
      {item.kind !== 'cy-style' && <p>{text(p.note)}</p>}
    </>
  )
}
function Results({
  rows,
  select,
  busy,
  id,
}: {
  rows: BundleSummary[]
  select: (r: BundleSummary) => void
  busy: boolean
  id: string | undefined
}) {
  const [limit, more] = useState(12)
  return (
    <div className={styles.results}>
      {rows.slice(0, limit).map((row) => (
        <button
          type="button"
          disabled={busy}
          key={row.id}
          aria-pressed={id === row.id}
          onClick={() => select(row)}
        >
          {row.title}
          <small>{row.key}</small>
        </button>
      ))}
      {limit < rows.length && (
        <button type="button" onClick={() => more(limit + 24)}>
          再看 24 项
        </button>
      )}
    </div>
  )
}
export function CyBundlePicker(props: Props) {
  return <Picker key={props.workspaceId + props.kind} {...props} />
}
function linkedStyle(rows: BundleSummary[], target: string) {
  const key = normalized(target)
  return rows.find((row) => row.id === target) ?? rows.find((row) => normalized(row.key) === key)
}
function usePicker({ workspaceId, kind }: Props) {
  const [query, setQuery] = useState('')
  const [rows, list] = useState<BundleSummary[]>([])
  const [writable, allow] = useState(false)
  const [item, show] = useState<BundleResource>()
  const [message, notice] = useState('')
  const { pending, run: perform } = usePendingActions()
  const busy = pending.size > 0
  const api = bundleClient(workspaceId, 'cy')
  async function run(fn: () => Promise<string>) {
    await perform('picker', async () => {
      notice('')
      try {
        notice(await fn())
      } catch (e) {
        show(undefined)
        notice(e instanceof Error ? e.message : '读取失败，请刷新')
      }
    })
  }
  function load(target?: string) {
    void run(async () => {
      show(undefined)
      list([])
      allow(false)
      const data = await api.list()
      const found = data.items.filter(
        (r) => r.source === 'cy' && r.kind === kind && r.visibility === 'shared',
      )
      list(found)
      allow(data.canWrite)
      if (target) {
        const row = linkedStyle(found, target)
        if (!row) return '风格已下架或不在此工作台'
        show(await current(row))
      }
      if (kind === 'cy-guide' && found[0]) show(await current(found[0]))
      return found.length ? '' : '暂无已发布资料'
    })
  }
  async function current(r: BundleSummary) {
    const result = await api.detail(r.id)
    if (
      result.source !== 'cy' ||
      result.visibility !== 'shared' ||
      result.kind !== kind ||
      result.version !== r.version ||
      result.revision !== r.revision ||
      result.key !== r.key
    )
      throw new Error('资料已变化，请刷新')
    return result
  }
  const matches = useMemo(
    () => rows.filter((r) => (r.key + ' ' + r.title).toLowerCase().includes(query.trim().toLowerCase())),
    [rows, query],
  )
  return { query, setQuery, writable, item, show, busy, message, notice, run, load, current, matches }
}
function Search({ state, kind }: { state: ReturnType<typeof usePicker>; kind: Props['kind'] }) {
  const { query, setQuery, busy, show, notice, load, matches } = state
  return (
    <div className={styles.tools}>
      {kind !== 'cy-guide' && (
        <input
          type="search"
          aria-label={'搜索' + labels[kind]}
          placeholder="输入标题或标识"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            show(undefined)
            notice('')
          }}
          disabled={busy}
        />
      )}
      <span>{matches.length} 项</span>
      <button type="button" disabled={busy} onClick={() => load()}>
        刷新目录
      </button>
    </div>
  )
}
function SoundLink({ workspaceId, projectId, kind }: Props) {
  if (kind !== 'cy-sound' || !projectId) return null
  return (
    <p>
      在此试听。替换动作音效或已授权的项目配乐，需要先建立剪辑时间线。
      <a href={projectEditorHref(workspaceId, projectId) + '#project-sound'}>进入本项目混音</a>
    </p>
  )
}
type PickerState = ReturnType<typeof usePicker>
function Selected({ props, state }: { props: Props; state: PickerState }) {
  const { workspaceId, disabled, controls, actions } = props
  const { item, writable, busy, run, current } = state
  const detail = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!item || item.kind !== 'cy-style') return
    detail.current?.focus({ preventScroll: true })
    detail.current?.closest('details')?.scrollIntoView({ block: 'start' })
  }, [item])
  if (!item) return null
  return (
    <div ref={detail} tabIndex={-1} className={styles.detail} key={item.id}>
      <Details item={item} workspaceId={workspaceId} />
      {props.links?.(item)}
      {writable && actions && (
        <fieldset disabled={disabled || busy}>
          {controls}
          {actions(item).map((a) => (
            <ActionButton
              key={a.label}
              label={a.label}
              busyLabel={a.label}
              busy={busy}
              variant={a.secondary ? 'secondary' : 'primary'}
              disabled={a.disabled}
              onClick={() => run(async () => a.apply(await current(item)))}
            />
          ))}
        </fieldset>
      )}
    </div>
  )
}
function useStyleTarget(kind: Props['kind']) {
  const root = useRef<HTMLDetailsElement>(null)
  const target = useRef('')
  useEffect(() => {
    if (kind !== 'cy-style' || !root.current) return
    const params = new URLSearchParams(window.location.search)
    target.current = params.get('cyStyle') ?? (params.has('gallery') ? params.get('style') : null) ?? ''
    if (target.current) root.current.open = true
  }, [kind])
  return { root, target }
}
function Picker(props: Props) {
  const { workspaceId, kind } = props
  const state = usePicker(props)
  const { query, item, show, busy, message, run, load, current, matches } = state
  const { root, target } = useStyleTarget(kind)
  function change(row?: BundleSummary) {
    show(undefined)
    state.notice('')
    if (row)
      void run(async () => {
        show(await current(row))
        return ''
      })
  }
  const selection = <Selected props={props} state={state} />
  return (
    <details
      ref={root}
      data-testid={kind}
      className={styles.picker}
      onToggle={(e) => {
        if (e.currentTarget.open) {
          load(target.current)
          target.current = ''
        } else show(undefined)
      }}
    >
      <summary>{labels[kind]}</summary>
      <div role="status">{busy ? '正在核对资料…' : message}</div>
      {kind === 'cy-style' ? (
        <StyleBrowser
          rows={matches}
          workspaceId={workspaceId}
          selected={item}
          busy={busy}
          change={change}
          refresh={() => load()}
        >
          {selection}
        </StyleBrowser>
      ) : (
        <>
          <Search state={state} kind={kind} />
          <SoundLink {...props} />
          <div className={styles.columns}>
            {kind !== 'cy-guide' && (
              <Results key={query} rows={matches} busy={busy} id={item?.id} select={change} />
            )}
            {selection}
          </div>
        </>
      )}
    </details>
  )
}
