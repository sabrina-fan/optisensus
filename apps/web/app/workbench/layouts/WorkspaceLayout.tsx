import type { HTMLAttributes, ReactNode } from 'react'
import { StateView, type StateViewProps } from '@optisensus/ui'
import { WorkspacePanel, type WorkspacePanelProps } from '../blocks/WorkspacePanel.tsx'
import blocks from '../blocks/WorkspaceBlocks.module.css'
import styles from './WorkspaceLayout.module.css'

type Common = {
  /** 主编辑区或列表的可访问名称。项目导航与工具由父级传入，避免重复请求。 */
  label: string
  children: ReactNode
  navigation?: ReactNode
  toolbar?: ReactNode
  inspector?: WorkspacePanelProps
  cost?: ReactNode
  actions?: ReactNode
  /** 首次进入或阻断态。撤权时替换整个项目，标题和操作只传安全内容。 */
  state?: StateViewProps | undefined
  /** flow 沿用文档滚动；viewport 固定壳高；shared 取消列内滚动，交给外层统一滚动。 */
  scroll?: 'flow' | 'viewport' | 'shared'
  /** workspace 保留旧外包语义；embedded 由调用方控制外围字体、间距、容器与滚动。 */
  mode?: 'workspace' | 'embedded'
  /** 主槽位 landmark。workspace 默认 region，embedded 默认 none。 */
  mainLandmark?: 'region' | 'none'
  /** workspace 兼容容器或显式关闭；embedded 默认不创建容器。 */
  containerQuery?: 'workspace' | 'none'
  /** 合并到布局根节点；className 与框架合并，其余属性原样透传。 */
  rootProps?: WorkspaceRootProps
}
export type WorkspaceRootProps = Omit<HTMLAttributes<HTMLDivElement>, 'children'> & {
  [key: `data-${string}`]: string | number | boolean | undefined
}
// tools 与折叠素材共用左栏。before/after 指窄屏相对主区的顺序，bottom 是用户显式选择的全宽底部模式。
type Creation = Common &
  (
    | { assets?: WorkspacePanelProps; tools?: never }
    | {
        tools: Pick<WorkspacePanelProps, 'label' | 'children'> & { placement?: 'before' | 'after' | 'bottom' }
        assets?: never
      }
  )
/** IC 无限画布、节点工作流。主区编排节点与连线，素材和属性分居两侧。
 * 窄屏按需展开，保存与退出留在工具栏。快捷键归画布，取消拖动恢复选区，关闭工具回焦来源节点。 */
export type CanvasLayoutProps = Creation & { variant: 'canvas' }
/** JM 口播与带看、CY 图书与动画。编辑当前段、页或场景，宽屏并排预览，窄屏收起目录和参数。
 * 切段保留草稿和选择，人物与音色独立。重做只作用于当前段，费用紧邻确认。 */
export type EditorLayoutProps = Creation & { variant: 'editor'; player?: ReactNode }
/** 视频剪辑、逐镜复刻、取帧。播放器下方是定位控件和独立横滚轨道，窄屏参数收起。
 * 业务共享键盘、拖动及逐帧时间点，切版本时核对来源与可用时长。 */
export type TimelineLayoutProps = Creation & { variant: 'timeline'; player: ReactNode; timeline: ReactNode }
/** 素材库、历史作品、风格图鉴。搜索、预览、选用，宽屏并列详情，窄屏按需展开。
 * 列表保留筛选、位置和同名标识，关闭回触发点，应用失败只重试原选择，未授权不提供应用按钮。 */
export type BrowserLayoutProps = Common & { variant: 'browser'; filters?: WorkspacePanelProps }
/** 权限、价格、模型配置。工具栏查询，列表对齐行操作，窄屏表格局部滚动，检查器收起。
 * 输入前标明影响，取消保留原值并回焦，提交期间由域锁定，异常先核对原记录。 */
export type ManagementLayoutProps = Common & { variant: 'management' }

type WorkspaceLayoutProps =
  | CanvasLayoutProps
  | EditorLayoutProps
  | TimelineLayoutProps
  | BrowserLayoutProps
  | ManagementLayoutProps

type LayoutMode = NonNullable<Common['mode']>
type LayoutScroll = NonNullable<Common['scroll']>
type MainLandmark = NonNullable<Common['mainLandmark']>
type ContainerQuery = NonNullable<Common['containerQuery']>

type LayoutSettings = {
  mode: LayoutMode
  scroll: LayoutScroll
  landmark: MainLandmark
  container: ContainerQuery
}

function layoutSettings(props: Pick<Common, 'mode' | 'scroll' | 'mainLandmark' | 'containerQuery'>) {
  const mode = props.mode ?? 'workspace'
  const legacyWorkspace = mode === 'workspace'
  return {
    mode,
    scroll: props.scroll ?? 'flow',
    landmark: props.mainLandmark ?? (legacyWorkspace ? 'region' : 'none'),
    container: props.containerQuery ?? (legacyWorkspace ? 'workspace' : 'none'),
  } satisfies LayoutSettings
}

function layoutRootClass(mode: LayoutMode, container: ContainerQuery, callerClassName?: string) {
  const classes = [mode === 'workspace' ? blocks.workspace : styles.embedded]
  if (mode === 'workspace' && container === 'none') classes.push(styles.noWorkspaceContainer)
  if (mode === 'embedded' && container === 'workspace') classes.push(styles.workspaceContainer)
  if (callerClassName) classes.push(callerClassName)
  return classes.join(' ')
}

function MainSlot({
  landmark,
  label,
  children,
}: {
  landmark: MainLandmark
  label: string
  children: ReactNode
}) {
  if (landmark === 'region') {
    return (
      <section className={styles.main} aria-label={label} data-workspace-main="">
        {children}
      </section>
    )
  }
  return (
    <div className={styles.main} data-workspace-main="">
      {children}
    </div>
  )
}

function PlayerSlot({ layout }: { layout: WorkspaceLayoutProps }) {
  const player = 'player' in layout ? layout.player : undefined
  if (!present(player)) return null
  return (
    <section className={styles.player} aria-label="播放器">
      {player}
    </section>
  )
}

function TimelineSlot({ layout }: { layout: WorkspaceLayoutProps }) {
  if (layout.variant !== 'timeline') return null
  return (
    <section tabIndex={0} className={styles.timeline} aria-label="时间线">
      {layout.timeline}
    </section>
  )
}

function InspectorSlot({
  inspector,
  variant,
}: {
  inspector?: WorkspacePanelProps | undefined
  variant: WorkspaceLayoutProps['variant']
}) {
  if (!inspector) return null
  return (
    <WorkspacePanel
      {...inspector}
      overlay={variant === 'canvas' || variant === 'timeline'}
      narrowPlacement={inspector.narrowPlacement ?? 'after'}
    />
  )
}

/**
 * 切换 variant 时保持组件和业务 key 不变。空态、加载和错误可在单个插槽使用 StateView。
 * 刷新中保留 children，重试只重读。权限、草稿、锁、确认和焦点返回由触发操作的域持有。
 */
export function WorkspaceLayout(props: WorkspaceLayoutProps) {
  if (props.state) return <StateView compact {...props.state} />
  const layout = layoutSettings(props)
  const { className: callerClassName, ...rootAttributes } = props.rootProps ?? {}
  const rootClass = layoutRootClass(layout.mode, layout.container, callerClassName)
  return (
    <div {...rootAttributes} className={rootClass} data-mode={layout.mode} data-container={layout.container}>
      <div
        className={styles.frame}
        data-layout={props.variant}
        data-scroll={layout.scroll}
        data-mode={layout.mode}
        data-container={layout.container}
      >
        {props.navigation}
        {props.toolbar}
        <div className={styles.content} data-workspace-content="">
          {sidePanel(props)}
          <div className={styles.stage}>
            <PlayerSlot layout={props} />
            <MainSlot landmark={layout.landmark} label={props.label}>
              {props.children}
            </MainSlot>
            <TimelineSlot layout={props} />
          </div>
          <InspectorSlot inspector={props.inspector} variant={props.variant} />
        </div>
        <Operations cost={props.cost} actions={props.actions} />
      </div>
    </div>
  )
}

function sidePanel(props: WorkspaceLayoutProps) {
  if ('tools' in props && props.tools) {
    const { label, children, placement = 'before' } = props.tools
    return (
      <section className={styles.tools} aria-label={label} data-placement={placement}>
        {children}
      </section>
    )
  }
  const side = props.variant === 'browser' ? props.filters : 'assets' in props ? props.assets : undefined
  return (
    side && (
      <WorkspacePanel
        {...side}
        overlay={props.variant === 'canvas'}
        narrowPlacement={side.narrowPlacement ?? 'before'}
      />
    )
  )
}

function present(node: ReactNode) {
  return node != null && typeof node !== 'boolean' && node !== ''
}
function Operations({ cost, actions }: Pick<Common, 'cost' | 'actions'>) {
  if (!present(cost) && !present(actions)) return null
  return (
    <div className={styles.operations} role="group" aria-label="操作">
      {present(cost) && <div className={styles.cost}>{cost}</div>}
      {actions}
    </div>
  )
}
