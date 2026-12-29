import type { TourPlanRow } from '../../../../../../lib/narration-tour-form.ts'

const side = '机位：车内侧面'
export function fixedCamera(area: string) {
  if (area === 'pool_inside') return 'selfie'
  if (area === 'pool_edge') return 'follow'
  return undefined
}
export function cameraHint(area: string, mode: unknown) {
  if (mode === 'car-side') return area === 'car_inside' ? undefined : '仅车内区域支持车内侧面。'
  if (mode !== 'selfie' && mode !== 'follow') return '本段不支持该机位。'
  const fixed = fixedCamera(area)
  if (!fixed || fixed === mode) return
  return fixed === 'follow' ? '泳池边仅支持跟随他拍。' : '泳池内仅支持手持自拍。'
}
export function cameraRow(row: TourPlanRow, mode: string) {
  const notes = row.notes
    .split('\n')
    .filter((line) => line !== side)
    .join('\n')
  return {
    ...row,
    camera: mode === 'car-side' ? 'follow' : mode,
    notes: mode === 'car-side' ? [notes, side].filter(Boolean).join('\n') : notes,
  }
}
