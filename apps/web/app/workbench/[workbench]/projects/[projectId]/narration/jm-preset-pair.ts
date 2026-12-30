import type { BundleResource } from '../../../../../../lib/bundles.ts'
import type { Group, PresetEditor } from './jm-presets.ts'

export type PresetFilters = Partial<Record<Group, { category: string; query: string }>>

function pick<T>(items: T[], current: (item: T) => boolean) {
  const alternatives = items.filter((item) => !current(item))
  const pool = alternatives.length ? alternatives : items
  return pool[Math.floor(Math.random() * pool.length)]
}

function choose(
  items: BundleResource[],
  kind: 'jm-scene' | 'jm-wardrobe',
  filters: PresetFilters,
  current: string,
) {
  const filter = filters[kind]
  const available = items.filter(
    (row) =>
      row.kind === kind && typeof row.payload.description === 'string' && row.payload.description.trim(),
  )
  const matches = available.filter((row) => {
    const { category, tags } = row.payload
    if (!filter) return true
    return (
      (!filter.category || category === filter.category) &&
      [row.title, tags, category].join(' ').includes(filter.query.trim())
    )
  })
  const selected = pick(matches.length ? matches : available, (row) => row.payload.description === current)
  if (!selected)
    throw new Error(kind === 'jm-scene' ? '没有可用场景，请刷新模板。' : '没有可用服装，请刷新模板。')
  return { selected, fallback: !matches.length }
}

export function pairOf(editor: PresetEditor, items: BundleResource[], filters: PresetFilters) {
  const clothes = choose(items, 'jm-wardrobe', filters, editor.wardrobe)
  const { form } = editor
  if (form.kind === 'tour') {
    const { theme, style } = form.tourSettings
    const group = editor.tour.catalog?.themes[theme]
    if (!group) throw new Error('请先加载当前带看主题。')
    const next = pick(group.styles, (item) => item.id === style)
    if (!next) throw new Error('当前主题没有可用风格。')
    return {
      rows: [clothes.selected] as const,
      style: next.id,
      scene: group.title + ' · ' + next.title,
      fallback: clothes.fallback,
    }
  }
  const scene = choose(items, 'jm-scene', filters, form.scene)
  return {
    rows: [clothes.selected, scene.selected] as const,
    style: null,
    scene: scene.selected.title,
    fallback: clothes.fallback || scene.fallback,
  }
}
