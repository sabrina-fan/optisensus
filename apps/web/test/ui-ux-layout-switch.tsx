import { useMemo, useState } from 'react'
import {
  ProjectNavigation,
  type ProjectChange,
  type ProjectLocation,
  ProjectNavigationProvider,
  useProjectNavigation,
} from '../app/workbench/blocks/ProjectNavigation.tsx'
function Alternate() {
  const { requestSwitch } = useProjectNavigation()
  return <button onClick={() => void requestSwitch('p2')}>切到第二项</button>
}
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
      <ProjectNavigation>{allowed && <Alternate />}</ProjectNavigation>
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
