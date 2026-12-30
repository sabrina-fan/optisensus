import { useEffect, useRef, useState } from 'react'
import { openCanvas, manageCanvas, type CanvasProjectSummary } from '../../../lib/canvas-archive-client.ts'
import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { useCanvasActionGate } from './CanvasArchiveControl.tsx'
import styles from './CanvasBatch.module.css'

type Target = Pick<CanvasProjectSummary, 'id' | 'version' | 'name'>
type Receipt = { item: Target; error: string }
type Props = {
  detail: WorkbenchDetail
  selected: Target[]
  all: Target[]
  disabled: boolean
  onFinish: (removed: Set<string>) => void
}

async function remove(workspace: string, item: Target, signal: AbortSignal) {
  const opened = await openCanvas(workspace, item.id)
  if (!opened.ok) return opened.error.message || '无法核对画布版本'
  if (signal.aborted) return '操作已取消'
  const current = opened.value
  if (current.id !== item.id || current.version !== item.version || current.status !== 'active')
    return '画布已变更，请刷新后重新确认。'
  const result = await manageCanvas(workspace, { kind: 'delete', project: current })
  return result.ok ? '' : result.error.message || '请刷新列表核对结果。'
}

function useDelete({ detail, selected, all, disabled, onFinish }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const gate = useCanvasActionGate()
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const [scope, setScope] = useState<'选中的' | '全部'>('选中的')
  const [targets, setTargets] = useState<Target[]>([])
  const [receipts, setReceipts] = useState<Receipt[]>([])
  const [running, setRunning] = useState(false)
  const failures = receipts.filter((row) => row.error)
  function ask(scope: '选中的' | '全部') {
    const items = scope === '全部' ? all : selected
    if (disabled || !items.length || pending.current) return
    setScope(scope)
    setTargets(items.map(({ id, version, name }) => ({ id, version, name })))
    setReceipts([])
    dialog.current?.showModal()
  }
  async function confirm() {
    if (disabled || pending.current || !gate.beginAction()) return
    const controller = new AbortController()
    pending.current = controller
    setRunning(true)
    const todo = receipts.length ? failures.map((row) => row.item) : targets
    const next = receipts.filter((row) => !row.error)
    try {
      for (const item of todo) {
        if (controller.signal.aborted) break
        const error = await remove(detail.workspace.id, item, controller.signal)
        next.push({ item, error })
        setReceipts([...next])
      }
    } finally {
      pending.current = null
      setRunning(false)
      gate.endAction()
    }
  }
  function finish() {
    if (pending.current) return
    dialog.current?.close()
    if (receipts.length) onFinish(new Set(receipts.filter((row) => !row.error).map((row) => row.item.id)))
  }
  return { dialog, ask, scope, targets, receipts, running, failures, confirm, finish }
}

export function CanvasDelete(props: Props) {
  const { detail, selected, disabled } = props
  const { dialog, ask, scope, targets, receipts, running, failures, confirm, finish } = useDelete(props)
  return (
    <>
      <button type="button" disabled={disabled || !selected.length} onClick={() => ask('选中的')}>
        删除选中
      </button>
      <button type="button" className={styles.danger} disabled={disabled} onClick={() => ask('全部')}>
        删除全部
      </button>
      <dialog
        ref={dialog}
        aria-label="删除画布"
        className={styles.dialog}
        onCancel={(event) => {
          event.preventDefault()
          finish()
        }}
      >
        <h3>{running ? '正在删除画布' : receipts.length ? '删除结果' : '确认删除画布？'}</h3>
        <p>
          工作空间「{detail.workspace.name}」 · {scope} {targets.length} 张画布
        </p>
        <Results targets={targets} receipts={receipts} running={running} />
        <div className={styles.actions}>
          {running ? (
            <span role="status">
              已处理 {receipts.length} / {targets.length}
            </span>
          ) : (
            <>
              <button type="button" onClick={finish}>
                {receipts.length ? '完成' : '取消'}
              </button>
              {(!receipts.length || failures.length > 0) && (
                <button
                  type="button"
                  className={styles.danger}
                  disabled={disabled}
                  onClick={() => void confirm()}
                >
                  {receipts.length ? '重试失败项' : '确认删除'}
                </button>
              )}
            </>
          )}
        </div>
      </dialog>
    </>
  )
}

function Results({
  targets,
  receipts,
  running,
}: Pick<ReturnType<typeof useDelete>, 'targets' | 'receipts' | 'running'>) {
  return (
    <div className={styles.results}>
      {!running && !receipts.length
        ? targets.map((item) => (
            <div key={item.id}>
              {item.name} · v{item.version}
            </div>
          ))
        : receipts.map(({ item, error }) => (
            <div key={item.id}>
              {item.name} · {error ? '未删除 · ' + error : '已删除'}
            </div>
          ))}
    </div>
  )
}
