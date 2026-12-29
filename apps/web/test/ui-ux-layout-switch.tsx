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
export function SwitchExample() {
  const [id, setId] = useState('p1')
  const [allowed, setAllowed] = useState(true)
  const [asked, setAsked] = useState(0)
  const [changed, setChanged] = useState(0)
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
      current={current}
      projects={projects}
      beforeSwitch={() =>
        new Promise<boolean>((resolve) => {
          setAsked((value) => value + 1)
          setAnswers((list) => [...list, resolve])
        })
      }
      onSwitch={({ to }: ProjectChange) => {
        setChanged((value) => value + 1)
        setId(to.projectId)
      }}
    >
      <h1>项目切换</h1>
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
