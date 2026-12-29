import type { ReactNode } from 'react'

export type AssetEntry = { id: string; title: string }
export type AssetView = 'list' | 'grid'
export type AssetAccess = 'write' | 'read' | 'revoked'

export type AssetSlots<T> = {
  kind?: (entry: T) => string
  qualifier?: (entry: T) => string | undefined
  attributes?: (entry: T) => Record<`data-${string}`, string>
  preview: (entry: T) => ReactNode
  details?: (entry: T) => ReactNode
  actions?: (entry: T, disabled: boolean) => ReactNode
  writeActions?: (entry: T, disabled: boolean, edit: ReactNode) => ReactNode
  inspector?: (entry: T, canWrite: boolean, disabled: boolean) => ReactNode
  editor?: (entry: T, close: () => void, disabled: boolean) => ReactNode
}

export type AssetBrowserProps<T extends AssetEntry> = {
  entries: readonly T[]
  access: AssetAccess
  slots: AssetSlots<T>
  selection?: { ids: readonly string[]; toggle: (id: string) => void }
  query: { value: string; change: (value: string) => void; placeholder?: string }
  filters?: { active: number; controls: ReactNode }
  create?: ReactNode
  loading: boolean
  empty: ReactNode
  error?: { message: string; retry: () => Promise<void> } | undefined
  disabled?: boolean
  pending?: (entry: T) => boolean
  initialView?: AssetView
  testPrefix?: string
}
