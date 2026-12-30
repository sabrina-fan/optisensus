import type { CanvasDocument } from '../../../lib/canvas-archive-types.ts'

type Panel = CanvasDocument['sidePanel']
export const minimum = 280
export const maximum = 480
export function panelWidth(value: number) {
  return Math.round(Math.min(maximum, Math.max(minimum, value)))
}

export function panelKey(account: string, canvas: string) {
  return JSON.stringify(['ic.sidePanel', account, canvas])
}

function isPanel(value: unknown): value is Panel {
  return (
    !!value &&
    typeof value === 'object' &&
    'open' in value &&
    typeof value.open === 'boolean' &&
    'width' in value &&
    typeof value.width === 'number' &&
    Number.isFinite(value.width)
  )
}
export function loadPanel(key: string, initial: Panel): Panel {
  try {
    const raw = key && localStorage.getItem(key)
    if (raw) {
      const value: unknown = JSON.parse(raw)
      if (isPanel(value)) return { open: value.open, width: panelWidth(value.width) }
    }
  } catch {
    // Browser storage can be disabled.
  }
  return { open: initial.open, width: panelWidth(initial.width) }
}

export function savePanel(key: string, panel: Panel) {
  if (!key) return
  try {
    localStorage.setItem(key, JSON.stringify(panel))
  } catch {
    // Keep the current view usable even when storage is unavailable.
  }
}

export const shortcuts = [
  ['Ctrl / ⌘ + S', '保存画布'],
  ['Ctrl / ⌘ + Z', '撤销'],
  ['Ctrl / ⌘ + Shift + Z 或 Ctrl / ⌘ + Y', '重做'],
  ['Ctrl / ⌘ + A', '全选节点'],
  ['Ctrl / ⌘ + G', '分组'],
  ['Ctrl / ⌘ + C / V', '复制 / 粘贴'],
  ['Delete / Backspace', '删除选中节点'],
  ['空格 + 拖动', '平移画布'],
  ['Enter', '打开聚焦节点'],
  ['Shift + F10', '打开节点或连线菜单'],
  ['Esc', '取消操作或清除选择'],
] as const
