import { useMemo, useState, type ReactNode } from 'react'
import {
  ProjectSelect,
  type ProjectChange,
  type ProjectLocation,
  ProjectNavigationProvider,
  useProjectNavigation,
} from '../app/workbench/blocks/ProjectNavigation.tsx'
function Alternate() {
  const { requestSwitch } = useProjectNavigation()
  return <button onClick={() => void requestSwitch('p2')}>切到第二项</button>
}
const LAYOUT_SWITCH_NAVIGATION = `
.layout-switch-navigation { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-width: 0; overflow-wrap: anywhere; }
.layout-switch-navigation select { min-height: var(--os-control-height); max-width: min(100%, 24rem); min-width: 0; font: inherit; color: var(--os-color-text); background: var(--os-color-surface); border: 1px solid var(--os-color-border-strong); border-radius: var(--os-radius-sm); padding-inline: 10px; }
.layout-switch-navigation summary { cursor: pointer; color: var(--os-color-accent); }
.layout-switch-navigation [role='alert'] { color: var(--os-color-danger); }
`
const choices = [
  { id: 'p1', name: '持续更新的非常长的项目名称-' + 'scene'.repeat(40) },
  { id: 'p2', name: '暮色' },
]
function useRoute() {
  const [finish, setFinish] = useState<(() => void) | null>(null)
  const [id, setId] = useState('p1')
  const [changed, setChanged] = useState(0)
  const onSwitch = ({ to }: ProjectChange) => {
    setChanged((value) => value + 1)
    if (location.hash !== '#route') return setId(to.projectId)
    return new Promise<void>((resolve) => {
      setFinish(() => () => {
        setId(to.projectId)
        setFinish(null)
        resolve()
      })
    })
  }
  return { id, finish, changed, onSwitch }
}
export function SwitchExample() {
  const { id, finish, changed, onSwitch } = useRoute()
  const [busy, setBusy] = useState(false)
  const [disabled, setDisabled] = useState(false)
  const [allowed, setAllowed] = useState(true)
  const [asked, setAsked] = useState(0)
  const [answers, setAnswers] = useState<Array<(ok: boolean) => void>>([])
  const current = useMemo<ProjectLocation>(
    () => ({ workspaceId: 'demo', workbench: 'jm' as const, projectId: id }),
    [id],
  )
  const projects = useMemo(() => (allowed ? choices : choices.slice(0, 1)), [allowed])
  function decide(ok: boolean) {
    answers[0]?.(ok)
    setAnswers((list) => list.slice(1))
  }
  return (
    <ProjectNavigationProvider
      scopeKey="user-1/task-new"
      busy={busy}
      disabled={disabled}
      current={current}
      projects={projects}
      beforeSwitch={() =>
        new Promise<boolean>((resolve) => {
          setAsked((value) => value + 1)
          setAnswers((list) => [...list, resolve])
        })
      }
      onSwitch={onSwitch}
    >
      <h1>项目切换</h1>
      {finish && <button onClick={finish}>完成路由切换</button>}
      <button onClick={() => setBusy(!busy)}>{busy ? '结束保存' : '保存草稿'}</button>
      <button onClick={() => setDisabled(!disabled)}>{disabled ? '允许切换' : '禁止切换'}</button>
      <SwitchNavigation allowed={allowed} alternate={<Alternate />} />
      <button onClick={() => setAllowed(!allowed)}>{allowed ? '撤销目标权限' : '恢复目标权限'}</button>
      <output data-testid="switch-count">
        {asked} / {changed}
      </output>
      {answers.length > 0 && (
        <>
          <button onClick={() => decide(false)}>留在当前项目</button>
          <button onClick={() => decide(true)}>继续切换</button>
        </>
      )}
    </ProjectNavigationProvider>
  )
}

export function SwitchNavigation({ allowed, alternate }: { allowed: boolean; alternate?: ReactNode }) {
  const { current, projects, requestSwitch, pending, disabled, error } = useProjectNavigation()
  const selected = projects.find((project) => project.id === current.projectId)
  if (!selected) return null
  return (
    <nav aria-label="项目导航" className="layout-switch-navigation" aria-busy={pending}>
      <style>{LAYOUT_SWITCH_NAVIGATION}</style>
      <ProjectSelect
        current={current}
        projects={projects}
        pending={pending}
        disabled={disabled}
        requestSwitch={requestSwitch}
      />
      {selected.name.length > 14 && (
        <details key={selected.id}>
          <summary>完整项目名</summary>
          {selected.name}
        </details>
      )}
      {allowed && alternate}
      {error && <span role="alert">切换失败，请核对草稿和当前项目后重试。</span>}
    </nav>
  )
}
