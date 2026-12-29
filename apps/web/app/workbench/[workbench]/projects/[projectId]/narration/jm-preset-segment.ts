import { cameraHint, cameraRow } from './tour-camera.ts'
import type { BundleResource } from '../../../../../../lib/bundles.ts'
import { JM_PROMPT_BUDGET } from '../../../../../../lib/narration-prompt-parse.ts'
import { tourOutfitOptions } from '../../../../../../lib/narration-tour-form.ts'
import { applyArea, type PresetEditor } from './jm-presets.ts'

function description(row: BundleResource) {
  const value = row.payload.description
  if (typeof value !== 'string' || !value.trim()) throw new Error('预设缺少描述。')
  return value
}
function append(text: string, row: BundleResource) {
  const line =
    row.kind === 'jm-camera'
      ? '机位：' + row.title
      : (row.kind === 'jm-scene' ? '场景：' : '服装：') + description(row)
  return text.split('\n').includes(line) ? text : [text, line].filter(Boolean).join('\n')
}
export function routeReady(editor: PresetEditor) {
  const { detail, detailLoading } = editor.tour
  return !!detail && !detailLoading && !detail.locked
}
function tourChange(editor: PresetEditor, row: BundleResource, position: number) {
  const tour = editor.tour
  const segment = tour.planRows[position]
  if (!segment || !routeReady(editor)) throw new Error('请先保存并规划带看路线。')
  const { area, theme } = segment
  if (row.kind === 'jm-wardrobe') {
    const options = tourOutfitOptions(tour.catalog, theme, area)
    if (!options.some((o) => o.value === 'custom')) throw new Error('此区域不支持自定义换装。')
    const text = description(row)
    if (Array.from(text).length > 1000) throw new Error('自定义服装不能超过 1000 字。')
    return () => {
      tour.setPlanField(position, 'outfit_mode', 'custom')
      tour.setPlanField(position, 'outfit_custom', text)
    }
  }
  if (row.kind === 'jm-camera') {
    const mode = String(row.payload.mode)
    const reason = cameraHint(area, mode)
    if (reason) throw new Error(reason)
    if (Array.from(cameraRow(segment, mode).notes).length > 1000) throw new Error('请先精简本段补充要求。')
    return () => tour.setPlanField(position, 'camera', mode)
  }
  const next = append(segment.notes, row)
  if (Array.from(next).length > 1000) throw new Error('追加场景后超过 1000 字，请先精简本段补充要求。')
  return () => tour.setPlanField(position, 'notes', next)
}
export function segmentChange(editor: PresetEditor, row: BundleResource, position: number) {
  if (row.kind === 'jm-tour') return () => applyArea(editor, row, position)
  if (editor.form.kind === 'tour') return tourChange(editor, row, position)
  const segment = editor.prompts?.segments[position]
  if (!segment?.editable) throw new Error('本段不可编辑。')
  const text = editor.promptDrafts[segment.index] ?? segment.prompt
  const next = append(text, row)
  if (next.length > JM_PROMPT_BUDGET) throw new Error('本段提示词已超限，请精简后再选用。')
  return () => editor.onPromptDraftChange(segment.index, next)
}
