import type { jmPresetClient } from '../../../../../../lib/jm-preset-requests.ts'
import type { BundleResource, BundleSummary } from '../../../../../../lib/bundles.ts'
import type { NarrationForm } from '../../../../../../lib/narration-form.ts'
import type { TourSettingsField } from '../../../../../../lib/narration-tour-types.ts'
import type { JmShootingMode, JmTask, JmTaskPrompts } from '../../../../../../lib/narration-types.ts'
import type { TourEditorState } from './use-tour-state.ts'

export type PresetEditor = {
  workspaceId: string
  projectId: string
  form: NarrationForm
  currentTask: JmTask | null
  prompts: JmTaskPrompts | null
  disabled: boolean
  shootingMode: JmShootingMode
  wardrobe: string
  tour: TourEditorState
  onFieldChange: (field: keyof NarrationForm, value: string) => void
  promptDrafts: Record<number, string>
  onPromptDraftChange: (index: number, value: string) => void
  onWardrobeChange: (value: string) => void
  onShootingModeChange: (mode: JmShootingMode) => void
  onTourFieldChange: (field: TourSettingsField, value: string | boolean) => void
}
export type PresetClient = ReturnType<typeof jmPresetClient>
export const groups = {
  'jm-scene': '场景',
  'jm-tour': '带看',
  'jm-wardrobe': '服装',
  'jm-camera': '机位',
  copy: '留存版本',
}
export type Group = keyof typeof groups

export function directory(rows: BundleSummary[], group: Group) {
  return rows.filter(
    (row) =>
      row.source === 'jm' &&
      Object.hasOwn(groups, row.kind) &&
      row.kind !== 'copy' &&
      (group === 'copy' ? row.visibility === 'copy' : row.visibility === 'shared' && row.kind === group),
  )
}
export function imageURL(client: Pick<PresetClient, 'mediaURL'>, row: BundleSummary) {
  return client.mediaURL(row.id, 'preview')
}
export function tourInfo(editor: PresetEditor, key: string) {
  const match = /^tour-([a-z]+)-([a-z]+)-([a-z_]+)$/u.exec(key)
  if (!match) return
  const [, theme, style, area] = match
  if (!theme || !style || !area) return
  const section = editor.tour.catalog?.themes[theme]
  if (!section) return
  const destination = section.areas.find((a) => a.id === area)
  const look = section.styles.find((s) => s.id === style)
  if (!destination || !look) return
  return {
    theme,
    style,
    area,
    destination,
    look,
    title: `${section.title} · ${look.title} · ${destination.title}`,
  }
}
export function caption(editor: PresetEditor, row: BundleSummary) {
  const title = row.kind === 'jm-tour' ? tourInfo(editor, row.key)?.title : row.title
  return row.visibility === 'copy' ? `${title ?? row.title} · v${row.version}` : (title ?? row.title)
}
export function validPreview(row: BundleResource) {
  const image = row.media[0]
  return (
    row.source === 'jm' &&
    row.media.length === 1 &&
    image?.key === 'preview' &&
    image.contentType === 'image/svg+xml'
  )
}
export function sceneOf(rows: BundleResource[], description: string) {
  if (!description) return
  return rows.find(
    ({ payload }) =>
      payload.description === description ||
      (Array.isArray(payload.legacy_descriptions) && payload.legacy_descriptions.includes(description)),
  )
}
export function locked(editor: PresetEditor) {
  const task = editor.currentTask
  return (
    editor.disabled ||
    (!!task &&
      (task.spent !== 0 || task.tour.frozen_segments.length > 0 || editor.prompts?.task.id !== task.id))
  )
}
function cameraMode(mode: unknown) {
  if (mode === 'tripod' || mode === 'car-side') return 'tripod'
  if (mode === 'selfie') return 'selfie'
  throw new Error('机位暂不可用。')
}
export function applyArea(editor: PresetEditor, row: BundleResource, position: number) {
  const info = tourInfo(editor, row.key)
  const { tour, form } = editor
  if (
    !info ||
    tour.planRows[position]?.theme !== info.theme ||
    form.tourSettings.style !== info.style ||
    tour.detailLoading ||
    tour.detail?.frozen_segments.includes(position)
  )
    throw new Error('分镜已变化，请重新选择。')
  if (tour.planRows[position].area === info.area) return
  tour.setPlanField(position, 'area', info.area)
  const outfit = info.destination.outfits[0]
  if (outfit) tour.setPlanField(position, 'outfit_mode', outfit)
}
export function applyPreset(editor: PresetEditor, row: BundleResource) {
  const { description, mode } = row.payload
  if (row.kind === 'jm-wardrobe' && typeof description === 'string') editor.onWardrobeChange(description)
  else if (row.kind === 'jm-scene' && typeof description === 'string')
    editor.onFieldChange('scene', description)
  else if (row.kind === 'jm-camera') {
    editor.onShootingModeChange(cameraMode(mode))
  } else if (row.kind === 'jm-tour') {
    const info = tourInfo(editor, row.key)
    if (!info) throw new Error('当前带看目录没有此区域。')
    editor.onTourFieldChange('theme', info.theme)
    editor.onTourFieldChange('style', info.style)
    editor.onTourFieldChange('route', 'theme')
  } else throw new Error('预设内容不完整，请重新核对。')
}

export function initialAppearance({
  wardrobe,
  shootingMode,
}: {
  wardrobe: string
  shootingMode: JmShootingMode
}) {
  return {
    ...(wardrobe ? { wardrobe } : {}),
    ...(shootingMode === 'selfie' ? { shooting_mode: shootingMode } : {}),
  }
}
