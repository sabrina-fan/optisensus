import { renderFail } from './errors.ts'

export type CardLayout = {
  layoutKey: keyof typeof boxes
  variant: number
  palette: string[]
  screenshotDigest: string
}

function validPalette(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    value.length <= 4 &&
    value.every((color) => typeof color === 'string' && /^#[0-9a-f]{6}$/u.test(color))
  )
}

export function parseCardLayout(value: Record<string, unknown>, templateId: string): CardLayout {
  const { layoutKey, variant, palette, screenshotDigest } = value
  if (
    templateId !== 'card' ||
    Object.keys(value).length !== 4 ||
    !validKey(layoutKey) ||
    (variant !== 0 && variant !== 1 && variant !== 2) ||
    !validPalette(palette) ||
    typeof screenshotDigest !== 'string' ||
    !/^[0-9a-f]{64}$/u.test(screenshotDigest)
  ) {
    renderFail('RENDER_RECIPE_INVALID', '卡片排版参数不合法', 'FIELD:layout')
  }
  return { layoutKey, variant, palette: [...palette], screenshotDigest }
}

// 左、上、宽、高均为输出画幅的百分比，审批缩略图与出片使用同一组坐标。
const boxes = {
  'atlas-route': [
    { image: [3, 10, 46, 76], title: [51, 10, 46, 76] },
    { image: [51, 10, 46, 76], title: [3, 10, 46, 76] },
    { image: [3, 4, 46, 60], title: [51, 4, 46, 76] },
  ],
  'index-board': [
    { image: [5, 3, 90, 60], title: [3, 64, 94, 29] },
    { image: [5, 32, 90, 60], title: [3, 3, 94, 29] },
    { image: [3, 3, 68, 60], title: [3, 64, 94, 29] },
  ],
  'stage-dark': [
    { image: [0, 0, 100, 100], title: [6, 32, 88, 32] },
    { image: [0, 0, 100, 100], title: [6, 60, 88, 32] },
    { image: [0, 0, 100, 100], title: [6, 4, 88, 32] },
  ],
} as const

function validKey(key: unknown): key is keyof typeof boxes {
  return typeof key === 'string' && Object.hasOwn(boxes, key)
}

export function cardBoxes({ layoutKey, variant }: Pick<CardLayout, 'layoutKey' | 'variant'>) {
  const box = boxes[layoutKey]?.[variant]
  if (!box) renderFail('RENDER_RECIPE_INVALID', '卡片构图不存在', 'FIELD:layout')
  return box
}
