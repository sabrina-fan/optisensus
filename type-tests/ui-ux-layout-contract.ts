import type {
  BrowserLayoutProps,
  EditorLayoutProps,
} from '../apps/web/app/workbench/layouts/WorkspaceLayout.tsx'

type ToolKey = 'label' | 'children' | 'placement'
type PanelControl =
  | 'open'
  | 'onOpenChange'
  | 'triggerRef'
  | 'collapsible'
  | 'presentation'
  | 'narrowPlacement'
type LayoutExtension = 'mode' | 'mainLandmark' | 'containerQuery' | 'rootProps'
type Check<T extends true> = T

export type LayoutContract = [
  Check<keyof NonNullable<EditorLayoutProps['tools']> extends ToolKey ? true : false>,
  Check<PanelControl extends keyof NonNullable<EditorLayoutProps['assets']> ? true : false>,
  Check<PanelControl extends keyof NonNullable<BrowserLayoutProps['filters']> ? true : false>,
  Check<PanelControl extends keyof NonNullable<EditorLayoutProps['inspector']> ? true : false>,
  Check<LayoutExtension extends keyof EditorLayoutProps ? true : false>,
  Check<'shared' extends NonNullable<EditorLayoutProps['scroll']> ? true : false>,
]
