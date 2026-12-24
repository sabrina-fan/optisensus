import type { OfflineCopy, ShellBrand } from '@optisensus/ui'

const brandBase = { name: 'Optisensus', tagline: '创作平台' }

export const AUTH_BRAND: ShellBrand = { ...brandBase, href: '/login' }
export const WORKBENCH_BRAND: ShellBrand = { ...brandBase, href: '/workbench' }
export const PUBLIC_BRAND: ShellBrand = { ...brandBase, href: '/' }

export const SHELL_OFFLINE_COPY: OfflineCopy = {
  offlineTitle: '网络已断开',
  offlineDescription: '当前界面使用本地保留内容；恢复连接后可继续操作。',
  restoredTitle: '网络已恢复',
  restoredDescription: '连接已恢复，可以继续操作。',
  dismissLabel: '知道了',
}
