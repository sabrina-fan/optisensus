import type { PresetFilters } from './jm-preset-pair.ts'
import { usePresetEntry, useToolOpen } from './StudioTool.tsx'
import { PresetPreview } from './PresetPreview.tsx'
import { useState } from 'react'
import type { BundleResource, BundleSummary } from '../../../../../../lib/bundles.ts'
import {
  caption,
  directory,
  groups,
  imageURL,
  locked,
  sceneOf,
  type Group,
  type PresetEditor,
  type PresetClient,
} from './jm-presets.ts'
import { useDirectory, usePreview } from './use-jm-presets.ts'
import styles from './jm-presets.module.css'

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
function supportsCamera(editor: PresetEditor, row: BundleSummary, scene: BundleResource | undefined) {
  if (editor.form.kind === 'tour') return row.key === 'camera-selfie' || row.key === 'camera-car-side'
  return row.key !== 'camera-car-side' || scene?.payload.context === 'vehicle'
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
    if (group === 'jm-camera' && !supportsCamera(editor, row, scene)) return false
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
const emptyFilter = { category: '', query: '' } as const

type FiltersProps = {
  filters: PresetFilters
  update: (next: PresetFilters) => void
}
function Browser({ editor, group, filters, update }: { editor: PresetEditor; group: Group } & FiltersProps) {
  const { client, rows, details, loading, error, refresh } = useDirectory(editor, group)
  const view = usePreview(client, editor)
  const { category: filter, query } = filters[group] ?? emptyFilter
  const setFilter = (category: string) => update({ ...filters, [group]: { category, query } })
  const setQuery = (text: string) => update({ ...filters, [group]: { category: filter, query: text } })

  const scene = sceneOf(details, editor.form.scene)
  const available = matches({ editor, group, rows, details, scene, filter, query })
  const categories = categoryChoices(editor, group, details)
  return (
    <>
      <div className={styles.bar}>
        <input
          disabled={view.busy}
          aria-label="检索预设"
          placeholder="名称或标签"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {categories.length > 0 && group !== 'jm-camera' && (
          <select
            disabled={view.busy}
            aria-label="预设分类"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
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
        <PairButton {...{ editor, group, view, filters, loading, error }} />
        <span>{loading ? '正在读取…' : `共 ${available.length} 项`}</span>
      </div>
      {group === 'jm-scene' && editor.form.kind === 'narration' && (
        <SceneCamera editor={editor} scene={scene} rows={directory(rows, 'jm-camera')} client={client} />
      )}
      {!loading && !error && !available.length && <p>没有匹配的预设。已保存的任务内容保持不变。</p>}
      <Results {...{ editor, view, available, error, client }} />
    </>
  )
}
function PairButton({
  editor,
  group,
  view,
  filters,
  loading,
  error,
}: {
  editor: PresetEditor
  group: Group
  view: ReturnType<typeof usePreview>
  filters: PresetFilters
  loading: boolean
  error: string
}) {
  if (group === 'copy') return null
  return (
    <button
      type="button"
      className={styles.apply}
      disabled={loading || !!error || view.busy || locked(editor)}
      onClick={() => void view.pair(filters)}
    >
      自动搭配一套
    </button>
  )
}

function quickApply(editor: PresetEditor, row: BundleSummary) {
  return (
    row.visibility === 'shared' &&
    (editor.form.kind === 'narration' || row.kind === 'jm-tour' || row.kind === 'jm-wardrobe')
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
      <div className={styles.grid} role="group" aria-label="预设缩略图">
        {available.map((row) => (
          <div key={row.id} className={styles.tile}>
            <button
              type="button"
              data-preset={row.key}
              disabled={view.busy}
              aria-pressed={selected?.id === row.id}
              onClick={() => void view.read(row)}
            >
              <img loading="lazy" alt="" src={imageURL(client, row)} />
              {caption(editor, row)}
            </button>
            {quickApply(editor, row) && (
              <button
                type="button"
                aria-label={'直接选用' + caption(editor, row)}
                disabled={view.busy || locked(editor)}
                onClick={() => void view.read(row, true)}
              >
                选用
              </button>
            )}
          </div>
        ))}
      </div>
      {(view.error || error) && <p role="alert">{view.error || error}</p>}
      {selected && <PresetPreview row={selected} editor={editor} client={client} view={view} />}
      {view.message && <p role="status">{view.message}</p>}
    </>
  )
}
export function JmPresetLibrary(editor: PresetEditor) {
  const drawer = useToolOpen('presets')
  const [open, setOpen] = useState(false)
  const tour = editor.form.kind === 'tour'
  const [group, setGroup] = usePresetGroup(tour)
  const [filters, update] = useState<PresetFilters>({})
  const tabs: Group[] = tour
    ? ['jm-tour', 'jm-wardrobe', 'jm-scene', 'jm-camera', 'copy']
    : ['jm-scene', 'jm-wardrobe', 'jm-camera', 'copy']
  return (
    <details
      data-testid="jm-presets"
      className={styles.library}
      open={drawer || open}
      onToggle={(e) => {
        if (!drawer) setOpen(e.currentTarget.open)
      }}
    >
      <summary hidden={drawer}>打开预设库</summary>
      {(open || drawer) && (
        <>
          {editor.wardrobe && (
            <details>
              <summary>当前服装</summary>
              <p>{editor.wardrobe}</p>
            </details>
          )}
          {editor.currentTask?.tour.frozen_segments.length ? (
            <p>本轮已有提交记录，仅可查看。换装换景请重新制作。</p>
          ) : null}
          <div className={styles.tabs}>
            {tabs.map((k) => (
              <button key={k} type="button" aria-pressed={group === k} onClick={() => setGroup(k)}>
                {groups[k]}
              </button>
            ))}
          </div>
          <Browser key={group} group={group} editor={editor} filters={filters} update={update} />
        </>
      )}
    </details>
  )
}

function usePresetGroup(tour: boolean) {
  const [group, setGroup] = useState<Group>(tour ? 'jm-tour' : 'jm-scene')
  const entry = usePresetEntry()
  const [previousEntry, setPreviousEntry] = useState(entry)
  if (entry !== previousEntry) {
    setPreviousEntry(entry)
    if (entry) setGroup(entry)
  }
  return [group, setGroup] as const
}
