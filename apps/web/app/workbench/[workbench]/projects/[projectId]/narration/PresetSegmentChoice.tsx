import { cameraHint } from './tour-camera.ts'
import { useState } from 'react'
import type { BundleResource } from '../../../../../../lib/bundles.ts'
import { locked, tourInfo, type PresetEditor } from './jm-presets.ts'
import { routeReady } from './jm-preset-segment.ts'
import styles from './jm-presets.module.css'

type Props = { editor: PresetEditor; row: BundleResource; busy: boolean; apply: (index: number) => void }
function areaHint({ editor, row }: Props, position: number) {
  const info = tourInfo(editor, row.key)
  const current = editor.form.tourSettings
  if (
    !info ||
    current.theme !== info.theme ||
    current.style !== info.style ||
    current.route !== 'theme' ||
    editor.tour.planRows[position]?.theme !== info.theme
  )
    return { disabled: true, hint: '先选用该主题与风格，再指定分段区域。' }
  const same = editor.tour.planRows[position].area === info.area
  return {
    disabled: false,
    hint: same ? '已是本段区域，保留当前设置。' : '更换区域会重置本段动线、切镜和搭配。',
  }
}
function guidance(props: Props, position: number) {
  const { editor, row } = props
  if (editor.form.kind === 'narration')
    return {
      disabled: !editor.prompts?.segments[position]?.editable,
      hint: '追加到本段提示词，保存前请核对原有描述。',
    }
  if (!routeReady(editor)) return { disabled: true, hint: '当前路线不可编辑。' }
  if (row.kind === 'jm-tour') return areaHint(props, position)
  if (row.kind === 'jm-wardrobe') return { disabled: false, hint: '替换本段服装，其他段保持原搭配。' }
  if (row.kind === 'jm-scene') return { disabled: false, hint: '追加至本段补充要求，保留路线与备注。' }
  return cameraGuide(editor.tour.planRows[position]?.area ?? '', row.payload.mode)
}
function cameraGuide(area: string, mode: unknown) {
  const reason = cameraHint(area, mode)
  return {
    disabled: !!reason,
    hint:
      reason ??
      (area === 'pool_inside'
        ? '泳池内仅支持手持自拍。'
        : mode === 'car-side'
          ? '跟随他拍，车内侧面构图写入本段补充要求。'
          : '本段改为手持自拍。'),
  }
}

export function SegmentChoice(props: Props) {
  const { editor, row, busy, apply } = props
  const [position, setPosition] = useState(0)
  const segments = editor.form.kind === 'tour' ? editor.tour.planRows : editor.prompts?.segments
  if (!segments?.length) return <p>保存并分段后可逐段选用。</p>
  const { disabled, hint } = guidance(props, position)
  return (
    <div className={styles.bar}>
      <select
        aria-label="应用到分段"
        disabled={busy}
        value={position}
        onChange={(e) => setPosition(Number(e.target.value))}
      >
        {segments.map((_, i) => (
          <option key={i} value={i}>
            第 {i + 1} 段
          </option>
        ))}
      </select>
      <button type="button" disabled={busy || locked(editor) || disabled} onClick={() => apply(position)}>
        {row.kind === 'jm-tour' ? '设为本段区域' : '应用到本段'}
      </button>
      <small>{hint}</small>
    </div>
  )
}
