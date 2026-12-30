import { useBoard } from '../app/ic-001/canvas/use-board.ts'
import { ArchiveScope } from '../app/ic-001/canvas/BoardArchiveMedia.tsx'
import { useImageTools } from '../app/ic-001/canvas/BoardImageTools.tsx'
import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import '@optisensus/ui/tokens.css'
import '@optisensus/ui/styles.css'
import '../app/globals.css'
import { CanvasNodeGeneration } from '../app/ic-001/canvas/canvas-node-generation.tsx'
import { canvas } from '../lib/business-api/ic.ts'
import { useStudio } from '../app/workbench/[workbench]/projects/[projectId]/hypit/use-studio.ts'
import { GenerationActions } from '../app/workbench/[workbench]/projects/[projectId]/hypit/GenerationActions.tsx'
import { HypitPreview } from '../app/workbench/[workbench]/projects/[projectId]/hypit/HypitPreview.tsx'

const scope = { workspaceId: 'w 1', projectId: 'p+1', storageKey: 'offline', canWrite: true }
const projectOptions = [{ id: scope.projectId, name: '合成项目', canWrite: true }]
function Studio() {
  const state = useStudio(scope)
  return (
    <>
      <HypitPreview disabled={state.busy} project={scope} state={state} />
      <GenerationActions state={state} canWrite />
      <output>{state.notice}</output>
    </>
  )
}

function Group({ current }: { current: canvas.CanvasProject }) {
  const board = useBoard(current.document, false)
  const tools = useImageTools(board, scope.workspaceId)
  return (
    <div ref={board.surface}>
      <button onClick={() => tools.download(board.current.nodes[0]!)}>分组下载</button>
      {board.message}
    </div>
  )
}

function Board() {
  const [current, setCurrent] = useState<canvas.CanvasProject>()
  async function open() {
    const result = await canvas.openCanvas(scope.workspaceId, 'c+1')
    if (result.ok) setCurrent(result.value)
  }
  useEffect(() => {
    void open()
  }, [])
  if (!current) return null
  if (location.pathname === '/group')
    return (
      <ArchiveScope canvas={current} workspace={scope.workspaceId}>
        <Group current={current} />
      </ArchiveScope>
    )
  return (
    <CanvasNodeGeneration
      canvas={current}
      workspaceId={scope.workspaceId}
      projects={projectOptions}
      disabled={false}
      onSaved={open}
    />
  )
}
createRoot(document.body).render(location.pathname === '/studio' ? <Studio /> : <Board />)
