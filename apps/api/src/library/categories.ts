export const LIBRARY_CATEGORIES = {
  hook: { label: '开场', tags: ['hook', 'opening'] },
  cat: { label: '猫咪', tags: ['cat', 'pet', 'hook'] },
  dog: { label: '狗狗', tags: ['dog', 'pet', 'hook'] },
  cover: { label: '封面', tags: ['cover', 'bookface', 'booktitle'] },
  flip: { label: '翻书', tags: ['flip'] },
  page: { label: '内页', tags: ['page'] },
  phone: { label: '手机', tags: ['phone'] },
  keys: { label: '键盘', tags: ['keys'] },
  camera: { label: '拍摄', tags: ['camera'] },
  life: { label: '生活', tags: ['life'] },
  scratch: { label: '猫抓板', tags: ['scratch', 'play'] },
  drink: { label: '饮水', tags: ['drink'] },
  play: { label: '玩具', tags: ['play'] },
  catfood: { label: '猫粮', tags: ['catfood'] },
  dogfood: { label: '狗粮', tags: ['dogfood'] },
  bed: { label: '宠物窝', tags: ['bed'] },
  cool: { label: '冰垫', tags: ['cool'] },
  walk: { label: '牵引绳', tags: ['walk', 'harness'] },
  buckle: { label: '扣带', tags: ['buckle', 'harness'] },
  packing: { label: '打包', tags: ['packing', 'shipping'] },
  conveyor: { label: '快递', tags: ['conveyor', 'shipping'] },
} as const

export type LibraryCategory = keyof typeof LIBRARY_CATEGORIES

export const LIBRARY_CATEGORY_KEYS = Object.keys(LIBRARY_CATEGORIES) as LibraryCategory[]

export const LIBRARY_PURPOSES = {
  footage: '自动选镜',
  material: '项目素材',
  cover: '封面',
  page: '内页',
} as const

export type LibraryPurpose = keyof typeof LIBRARY_PURPOSES

export const LIBRARY_PURPOSE_KEYS = Object.keys(LIBRARY_PURPOSES) as LibraryPurpose[]

export const LIBRARY_KINDS = {
  '.mp4': { kind: 'video', contentType: 'video/mp4' },
  '.m4v': { kind: 'video', contentType: 'video/mp4' },
  '.mov': { kind: 'video', contentType: 'video/quicktime' },
  '.webm': { kind: 'video', contentType: 'video/webm' },
  '.png': { kind: 'image', contentType: 'image/png' },
  '.jpg': { kind: 'image', contentType: 'image/jpeg' },
  '.jpeg': { kind: 'image', contentType: 'image/jpeg' },
  '.webp': { kind: 'image', contentType: 'image/webp' },
} as const

export type LibraryKind = (typeof LIBRARY_KINDS)[keyof typeof LIBRARY_KINDS]['kind']

export const MAX_LIBRARY_BYTES = 300_000_000
export const MAX_RELATIVE_PATH = 1024

export function isLibraryCategory(value: unknown): value is LibraryCategory {
  return typeof value === 'string' && Object.hasOwn(LIBRARY_CATEGORIES, value)
}

export function isLibraryPurpose(value: unknown): value is LibraryPurpose {
  return typeof value === 'string' && Object.hasOwn(LIBRARY_PURPOSES, value)
}
