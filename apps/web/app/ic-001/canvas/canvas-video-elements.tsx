import { useEffect, useState } from 'react'
import { elementLimits, checkAssets, type ElementItem } from '../../../lib/ic/canvas/canvas-node-elements.ts'
import { readVideoElements } from '../../../lib/video-generation-task-parse.ts'
import { fetchVideoAssets } from '../../../lib/video-generation-client.ts'
import type { VideoAsset } from '../../../lib/video-generation-types.ts'
import { VideoRowActions, useVideoRows, type VideoEditor } from './canvas-video-shots.tsx'
import styles from './CanvasArchive.module.css'

type Limits = NonNullable<ReturnType<typeof elementLimits>>
type BindingProps = {
  item: ElementItem
  assets: VideoAsset[]
  limits: Limits
  change: (next: ElementItem) => void
}
function Bindings({ item, assets, limits, change }: BindingProps) {
  const references = item.references
  function bind(index: number, id: string) {
    const next = references.slice()
    const selected = assets.find((a) => a.versionId === id)
    if (selected) next[index] = { assetId: selected.id, versionId: selected.versionId }
    else next.splice(index, 1)
    change({ ...item, references: next })
  }
  const options = assets.filter(
    (a) => a.status === 'active' && limits.mediaKinds.some((k) => a.contentType.startsWith(k + '/')),
  )
  return Array.from({ length: Math.min(limits.perItem, references.length + 1) }, (_, i) => {
    const value = references[i]?.versionId ?? ''
    return (
      <label key={i}>
        素材 {i + 1}
        <select className={styles.select} value={value} onChange={(e) => bind(i, e.target.value)}>
          <option value="">{value ? '解除此绑定' : '选择素材'}</option>
          {value && !options.some((a) => a.versionId === value) && (
            <option disabled value={value}>
              素材已断开
            </option>
          )}
          {options.map((a) => (
            <option
              key={a.versionId}
              value={a.versionId}
              disabled={references.some((r, n) => n !== i && r.versionId === a.versionId)}
            >
              {a.name} · v{a.versionNumber}
            </option>
          ))}
        </select>
      </label>
    )
  })
}
function Fields(props: BindingProps) {
  const { item, change, limits } = props
  return (
    <>
      <label>
        元素名称
        <input
          className={styles.input}
          value={item.name}
          onChange={(e) => change({ ...item, name: e.target.value })}
        />
      </label>
      <label>
        角色
        <select
          className={styles.select}
          value={item.role}
          onChange={(e) => change({ ...item, role: e.target.value })}
        >
          {limits.roles.map((role) => (
            <option key={role} value={role}>
              {role}
            </option>
          ))}
        </select>
      </label>
      <label>
        说明
        <input
          className={styles.input}
          value={item.description ?? ''}
          onChange={(e) => {
            const { description: _description, ...rest } = item
            change(e.target.value ? { ...rest, description: e.target.value } : rest)
          }}
        />
      </label>
      <Bindings {...props} />
    </>
  )
}
function useAssets(workspaceId: string, projectId: string) {
  const [assets, setAssets] = useState<VideoAsset[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    if (!projectId) return
    let live = true
    fetchVideoAssets(workspaceId, projectId)
      .then((list) => {
        if (live) setAssets(list)
      })
      .catch(() => {
        if (live) setError('读取授权素材失败，请重新选择项目')
      })
    return () => {
      live = false
    }
  }, [workspaceId, projectId])
  return { assets, error }
}
function issueOf(props: VideoEditor, rows: ElementItem[], assets: VideoAsset[]) {
  try {
    checkAssets(rows, assets, props.profile)
    return ''
  } catch (e) {
    return e instanceof Error ? e.message : '请核对元素'
  }
}
export function ElementPanel(props: VideoEditor) {
  const limits = elementLimits(props.profile)
  if (!limits) return props.node.metadata.elements ? <p>当前档案不支持已绑定元素，请切换模型。</p> : null
  if (!props.projectId) return <p>选择归档项目后可绑定视频元素。</p>
  return <Editor {...props} limits={limits} />
}
function Editor(props: VideoEditor & { limits: Limits }) {
  const { limits, assets, rows, update, save, reset, dirty, locked, error, issue, add } = useElements(props)
  return (
    <details>
      <summary>
        视频元素 · {rows.length} / {limits.maxCount}
      </summary>
      <p>
        绑定当前项目的素材版本。每个元素最多 {limits.perItem} 份素材，含普通参考共 {limits.maxReferences} 份。
      </p>
      {rows.map((item, i) => (
        <fieldset className={styles.fieldGroup} key={i} disabled={locked}>
          <legend>元素 {i + 1}</legend>
          <Fields
            item={item}
            assets={assets}
            limits={limits}
            change={(next) => update(rows.map((r, n) => (n === i ? next : r)))}
          />
          <button
            type="button"
            className={styles.button}
            onClick={() => update(rows.filter((_, n) => i !== n))}
          >
            解绑元素
          </button>
        </fieldset>
      ))}
      <div className={styles.inlineControls}>
        <button
          type="button"
          className={styles.button}
          disabled={locked || rows.length >= limits.maxCount}
          onClick={add}
        >
          添加元素
        </button>
        <VideoRowActions
          label="保存元素"
          save={save}
          reset={reset}
          locked={locked}
          dirty={dirty}
          error={error}
          issue={issue}
        />
      </div>
    </details>
  )
}

function useElements(props: VideoEditor & { limits: Limits }) {
  const { limits } = props
  const { assets, error: loadError } = useAssets(props.workspaceId, props.projectId)
  const initial = readVideoElements(props.node.metadata.elements) ?? []
  const { rows, update, save, reset, dirty, locked, error } = useVideoRows<ElementItem>(
    props,
    'elements',
    initial,
  )
  const issue = loadError || issueOf(props, rows, assets)
  const add = () => update([...rows, { name: '', role: limits.roles[0] ?? '', references: [] }])
  return { limits, assets, rows, update, save, reset, dirty, locked, error, issue, add }
}
