import { useState } from 'react'
import type { BundleResource, BundleSummary } from '../../../../../../lib/bundles.ts'
import {
  caption,
  directory,
  groups,
  imageURL,
  locked,
  sceneOf,
  tourInfo,
  type Group,
  type PresetEditor,
  type PresetClient,
} from './jm-presets.ts'
import { useDirectory, usePreview } from './use-jm-presets.ts'
import styles from './jm-presets.module.css'

type PreviewProps = {
  editor: PresetEditor
  row: BundleResource
  client: PresetClient
  onArea: (position: number) => void
}
function TourDescription({ editor, row, onArea }: PreviewProps) {
  const info = tourInfo(editor, row.key)
  const [position, setPosition] = useState(0)
  if (!info) return <p>当前目录暂无对应区域。</p>
  const { destination, look, theme, style } = info
  const { tour, form } = editor
  const current = form.tourSettings
  const ready = current.theme === theme && current.style === style && current.route === 'theme'
  const segment = tour.planRows[position]
  const usable = segment?.theme === theme && ready && !locked(editor) && !tour.detailLoading
  return (
    <>
      <p>{look.description}</p>
      <p>{destination.description}</p>
      <p>{[...new Set([destination.ambience, destination.sound])].join(' · ')}</p>
      <p>可选服装　{destination.outfits.map((k) => tour.catalog?.outfits[k]).join('、')}</p>
      {row.visibility === 'shared' && (
        <>
          <p>选用将设为指定主题路线和此风格。保存并分段后，可将区域用于分镜。</p>
          {tour.planRows.length > 0 && (
            <div className={styles.bar}>
              <select
                aria-label="应用到分段"
                value={position}
                onChange={(e) => setPosition(Number(e.target.value))}
              >
                {tour.planRows.map((_, i) => (
                  <option key={i} value={i}>
                    第 {i + 1} 段
                  </option>
                ))}
              </select>
              <button type="button" disabled={!usable} onClick={() => onArea(position)}>
                设为本段区域
              </button>
              <span>将重置本段动线、切镜和搭配，请保存带看路线。</span>
            </div>
          )}
        </>
      )}
    </>
  )
}
function SceneDetails({ row }: { row: BundleResource }) {
  const fields = {
    posture: '姿态',
    spatial_rules: '空间',
    lighting: '光线',
    natural_detail: '自然变化',
    ambience: '环境声',
    exterior_label: '车外环境',
  }
  if (row.kind !== 'jm-scene') return null
  return (
    <details>
      <summary>查看场景细节</summary>
      {Object.entries(fields).map(([key, title]) => {
        const value = row.payload[key]
        return typeof value === 'string' ? (
          <p key={key}>
            {title}　{value}
          </p>
        ) : null
      })}
    </details>
  )
}
function Description(props: PreviewProps) {
  const { row, editor, client } = props
  const data = row.payload
  const label = caption(editor, row)
  return (
    <div className={styles.info}>
      <img src={imageURL(client, row)} alt={label} />
      <div>
        <strong>{label}</strong>
        {row.visibility === 'shared' && <> · v{row.version}</>}
        {row.kind === 'jm-tour' ? (
          <TourDescription {...props} />
        ) : (
          <>
            <p>{[data.category, data.tags].filter((x) => typeof x === 'string').join(' · ')}</p>
            {typeof data.description === 'string' && <p>{data.description}</p>}
            <SceneDetails row={row} />
          </>
        )}
      </div>
    </div>
  )
}
function SceneCamera({
  editor,
  scene,
  rows,
  client,
}: {
  editor: PresetEditor
  scene: BundleResource | undefined
  rows: BundleSummary[]
  client: PresetClient
}) {
  const mode =
    editor.shootingMode === 'selfie' ? 'selfie' : scene?.payload.context === 'vehicle' ? 'car-side' : 'tripod'
  const camera = rows.find((r) => r.key === 'camera-' + mode)
  if (!camera) return null
  return (
    <div className={styles.bar}>
      <img width={84} alt="构图示意" src={imageURL(client, camera)} />
      <span>{camera.title}</span>
      {scene && (
        <span>
          {scene.title}
          {scene.payload.description !== editor.form.scene ? '（旧描述）' : ''}
        </span>
      )}
    </div>
  )
}
function matches({
  editor,
  group,
  rows,
  details,
  scene,
  filter,
  query,
}: {
  editor: PresetEditor
  group: Group
  rows: BundleSummary[]
  details: BundleResource[]
  scene: BundleResource | undefined
  filter: string
  query: string
}) {
  const byId = new Map(details.map((d) => [d.id, d.payload]))
  const lookup = (row: BundleSummary) => {
    const data = byId.get(row.id)
    const category =
      group === 'jm-tour' ? editor.tour.catalog?.themes[row.key.split('-')[1] ?? '']?.title : data?.category
    return { category, haystack: [caption(editor, row), data?.tags, category].join(' ') }
  }
  return directory(rows, group).filter((row) => {
    if (group === 'jm-camera' && row.key === 'camera-car-side' && scene?.payload.context !== 'vehicle')
      return false
    const { category, haystack } = lookup(row)
    return (!filter || category === filter) && haystack.includes(query.trim())
  })
}
function categoryChoices(editor: PresetEditor, group: Group, details: BundleResource[]) {
  return group === 'jm-tour'
    ? Object.values(editor.tour.catalog?.themes ?? {}).map((t) => t.title)
    : Array.from(
        new Set(details.map((d) => d.payload.category).filter((c): c is string => typeof c === 'string')),
      )
}
function Browser({ editor, group }: { editor: PresetEditor; group: Group }) {
  const { client, rows, details, loading, error, refresh } = useDirectory(editor, group)
  const view = usePreview(client, editor)
  const [filter, setFilter] = useState('')
  const [query, setQuery] = useState('')

  const scene = sceneOf(details, editor.form.scene)
  const available = matches({ editor, group, rows, details, scene, filter, query })
  const categories = categoryChoices(editor, group, details)
  return (
    <>
      <div className={styles.bar}>
        <input
          aria-label="检索预设"
          placeholder="名称或标签"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {categories.length > 0 && group !== 'jm-camera' && (
          <select aria-label="预设分类" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">全部分类</option>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        )}
        <button
          type="button"
          onClick={() => {
            view.clear()
            refresh()
          }}
        >
          刷新
        </button>
        <span>{loading ? '正在读取…' : `共 ${available.length} 项`}</span>
      </div>
      {group === 'jm-scene' && (
        <SceneCamera editor={editor} scene={scene} rows={directory(rows, 'jm-camera')} client={client} />
      )}
      {!loading && !error && !available.length && <p>没有匹配的预设。已保存的任务内容保持不变。</p>}
      <Results {...{ editor, view, available, error, client }} />
    </>
  )
}
function Results({
  editor,
  view,
  available,
  error,
  client,
}: {
  editor: PresetEditor
  view: ReturnType<typeof usePreview>
  available: BundleSummary[]
  error: string
  client: PresetClient
}) {
  const selected = available.find((r) => r.id === view.selected?.id) ? view.selected : undefined
  return (
    <>
      <div className={styles.grid}>
        {available.map((row) => (
          <button
            type="button"
            key={row.id}
            disabled={view.busy}
            aria-pressed={selected?.id === row.id}
            onClick={() => void view.read(row)}
          >
            <img loading="lazy" alt="" src={imageURL(client, row)} />
            {caption(editor, row)}
          </button>
        ))}
      </div>
      {(view.error || error) && <p role="alert">{view.error || error}</p>}
      {selected && (
        <>
          <Description
            onArea={(position) => void view.read(selected, position)}
            row={selected}
            editor={editor}
            client={client}
          />
          {selected.visibility === 'shared' && (
            <button
              type="button"
              disabled={view.busy || locked(editor)}
              onClick={() => void view.read(selected, true)}
            >
              选用并留存此版本
            </button>
          )}
        </>
      )}
      {view.message && <p role="status">{view.message}</p>}
    </>
  )
}
export function JmPresetLibrary(editor: PresetEditor) {
  const [open, setOpen] = useState(false)
  const tour = editor.form.kind === 'tour'
  const [group, setGroup] = useState<Group>(tour ? 'jm-tour' : 'jm-scene')
  const tabs: Group[] = tour
    ? ['jm-tour', 'jm-wardrobe', 'copy']
    : ['jm-scene', 'jm-wardrobe', 'jm-camera', 'copy']
  return (
    <details
      data-testid="jm-presets"
      className={styles.library}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>打开预设库</summary>
      {open && (
        <>
          <p>示意图仅供选款，选用后会在我的资料保留副本，不替换人物与音色。</p>
          {editor.wardrobe && <p>当前服装　{editor.wardrobe}</p>}
          {editor.currentTask?.tour.frozen_segments.length ? (
            <p>本轮已有提交记录，仅可查看。换装换景请重新制作。</p>
          ) : null}
          <div className={styles.bar}>
            {tabs.map((k) => (
              <button key={k} type="button" aria-pressed={group === k} onClick={() => setGroup(k)}>
                {groups[k]}
              </button>
            ))}
          </div>
          <Browser key={group} group={group} editor={editor} />
        </>
      )}
    </details>
  )
}
