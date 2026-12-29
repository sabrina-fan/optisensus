'use client'
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import type { ProjectSummary, WorkbenchKind } from '../../../lib/workbench-model.ts'
import styles from './WorkspaceBlocks.module.css'

export type ProjectLocation = Readonly<{ workspaceId: string; workbench: WorkbenchKind; projectId: string }>
export type ProjectChange = Readonly<{ from: ProjectLocation; to: ProjectLocation }>
type Choice = Pick<ProjectSummary, 'id' | 'name'>
type Scope = {
  /** 不含凭据。账号、授权或任务身份（包括未保存的新任务）改变时更新。 */
  scopeKey: string
  current: ProjectLocation
  projects: readonly Choice[]
}
export type ProjectNavigationProps = Scope & {
  /** 保存或路由过渡期间传 true。会使尚未完成的确认失效。 */
  busy?: boolean
  /** 业务上不可切换，不表示正在保存。 */
  disabled?: boolean
  /** 在域内核对最新脏稿和版本。保存未完成、拒绝或取消返回 false。 */
  beforeSwitch: (change: ProjectChange) => boolean | Promise<boolean>
  /** 只在放行后执行。域负责原路由、查询串、锚点及服务端鉴权。 */
  onSwitch: (change: ProjectChange) => void | Promise<void>
  returnFocus?: RefObject<HTMLElement | null>
  children: ReactNode
}
type Navigation = Scope & {
  pending: boolean
  disabled: boolean
  error: boolean
  requestSwitch: (projectId: string) => Promise<boolean>
}
const Context = createContext<Navigation | null>(null)
export function useProjectNavigation() {
  const value = useContext(Context)
  if (!value) throw Error('请在 ProjectNavigationProvider 内使用项目切换')
  return value
}
function available(scope: Scope, id: string) {
  return scope.projects.some((project) => project.id === id)
}
function sameScope(a: Scope, b: Scope) {
  return (
    a.scopeKey === b.scopeKey &&
    a.current.workspaceId === b.current.workspaceId &&
    a.current.workbench === b.current.workbench &&
    a.current.projectId === b.current.projectId
  )
}

function locked(props: ProjectNavigationProps) {
  return Boolean(props.busy || props.disabled)
}
function canSwitch(scope: ProjectNavigationProps, target: string, switching = false) {
  return (
    (switching || !locked(scope)) &&
    target !== scope.current.projectId &&
    available(scope, target) &&
    available(scope, scope.current.projectId)
  )
}
function restoreFocus(origin: Element | null, fallback: ProjectNavigationProps['returnFocus']) {
  if (origin instanceof HTMLElement && origin.isConnected && origin.checkVisibility()) {
    origin.focus({ preventScroll: true })
    if (document.activeElement === origin) return
  }
  fallback?.current?.focus({ preventScroll: true })
}

function useSwitchState(props: ProjectNavigationProps) {
  const latest = useRef(props)
  const active = useRef<{ target: string; switching: boolean } | null>(null)
  const refocus = useRef<Element | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)
  useLayoutEffect(() => {
    if (
      !sameScope(latest.current, props) ||
      (active.current && !canSwitch(props, active.current.target, active.current.switching))
    ) {
      refocus.current = null
      active.current = null
      setPending(false)
      setError(false)
    }
    latest.current = props
  }, [props])
  // 原生 disabled 期间无法聚焦，等 React 提交解锁后再返回。
  useLayoutEffect(() => {
    if (!pending && refocus.current) {
      restoreFocus(refocus.current, props.returnFocus)
      refocus.current = null
    }
  }, [pending, props.returnFocus])
  useLayoutEffect(
    () => () => {
      active.current = null
    },
    [],
  )
  return { latest, active, refocus, pending, setPending, error, setError }
}

function useSwitch(props: ProjectNavigationProps) {
  const { latest, active, refocus, pending, setPending, error, setError } = useSwitchState(props)
  const requestSwitch = useCallback(
    async (projectId: string) => {
      const source = latest.current
      if (active.current || !canSwitch(source, projectId)) return false
      const href = window.location.href
      const origin = document.activeElement
      const change = { from: source.current, to: { ...source.current, projectId } }
      const attempt = { target: projectId, switching: false }
      active.current = attempt
      setPending(true)
      setError(false)
      try {
        const approved = await source.beforeSwitch(change)
        if (active.current !== attempt || window.location.href !== href) return false
        if (!approved) {
          refocus.current = origin
          return false
        }
        // 外部保存可打断确认，不能解除已发起的路由锁。
        attempt.switching = true
        await latest.current.onSwitch(change)
        return true
      } catch {
        if (active.current === attempt) {
          setError(true)
          refocus.current = origin
        }
        return false
      } finally {
        if (active.current === attempt) {
          active.current = null
          setPending(false)
        }
      }
    },
    [active, latest, refocus, setPending, setError],
  )
  return { pending: pending || Boolean(props.busy), disabled: pending || locked(props), error, requestSwitch }
}
export function ProjectNavigationProvider(props: ProjectNavigationProps) {
  const { current, projects, scopeKey, children } = props
  const { pending, disabled, error, requestSwitch } = useSwitch(props)
  const navigation = useMemo(
    () => ({ current, projects, scopeKey, pending, disabled, error, requestSwitch }),
    [current, projects, scopeKey, pending, disabled, error, requestSwitch],
  )
  return <Context.Provider value={navigation}>{children}</Context.Provider>
}
export function ProjectNavigation({ children }: { children?: ReactNode }) {
  const { current, projects, requestSwitch, pending, disabled, error } = useProjectNavigation()
  const selected = projects.find((project) => project.id === current.projectId)
  if (!selected) return null
  return (
    <nav aria-label="项目导航" className={styles.navigation} aria-busy={pending}>
      <select
        aria-label="当前项目"
        title={selected.name}
        disabled={disabled}
        aria-busy={pending}
        aria-disabled={disabled}
        value={current.projectId}
        onChange={(e) => void requestSwitch(e.currentTarget.value)}
      >
        {projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
          </option>
        ))}
      </select>
      {selected.name.length > 14 && (
        <details key={selected.id}>
          <summary>完整项目名</summary>
          {selected.name}
        </details>
      )}
      {children}
      {error && <span role="alert">切换失败，请核对草稿和当前项目后重试。</span>}
    </nav>
  )
}
