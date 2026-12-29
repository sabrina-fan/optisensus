import type { BrowserLayoutProps, EditorLayoutProps } from '../app/workbench/layouts/WorkspaceLayout.tsx'

type ToolKey = 'label' | 'children' | 'placement'
type PanelControl = 'open' | 'onOpenChange' | 'triggerRef'
type Check<T extends true> = T

export type LayoutContract = [
  Check<keyof NonNullable<EditorLayoutProps['tools']> extends ToolKey ? true : false>,
  Check<PanelControl extends keyof NonNullable<EditorLayoutProps['assets']> ? true : false>,
  Check<PanelControl extends keyof NonNullable<BrowserLayoutProps['filters']> ? true : false>,
  Check<PanelControl extends keyof NonNullable<EditorLayoutProps['inspector']> ? true : false>,
]
