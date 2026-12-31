import { directorUser as fetchActor } from '../../ic-005/director-lab/director-access.ts'
import { nodeOrder } from '../../../lib/ic/canvas/node-writeback.ts'
import { imageOrderPlan } from '../../../lib/image-order-plan.ts'
import { runNode, type NodeRun } from './canvas-node-client.ts'

export type ImageOrder = Awaited<ReturnType<typeof runNode>>
export type Batch = { run: NodeRun; source: string; actor: string }

// 只记已经尝试的前缀，不把未派发的目标当成恢复任务。
export function attempted(source: string) {
  const value = sessionStorage.getItem(source + ':sent')
  if (value === null) return 0
  if (!/^(?:[1-9]|1[0-5])$/u.test(value)) return -1
  return Number(value)
}

async function executeOrders(
  batch: Batch,
  recover: boolean,
  active: () => boolean,
  show: (index: number, result: ImageOrder) => void,
  end: number,
) {
  const { run, source, actor } = batch
  const ids = new Set<string>()
  for (let index = 0; index < end; index++) {
    if (!active()) return
    const part = {
      source,
      actor,
      index,
      recover,
      beforeSend() {
        if (!active()) throw new Error('画布已切换')
        if (attempted(source) !== index) throw new Error('分张记录已变化，请核对原单')
        sessionStorage.setItem(source + ':sent', String(index + 1))
        if (attempted(source) !== index + 1) throw new Error('分张记录保存失败，已停止提交')
      },
    }
    const result = await runNode({ ...run, part })
    if (ids.has(result.id)) throw new Error('分张任务号重复，请核对原单')
    ids.add(result.id)
    show(index, result)
    if (!recover && !['succeeded', 'pending', 'running'].includes(result.status))
      throw new Error('该笔未成功，已停止后续提交')
  }
}

function checkedCount({ run, source }: Batch, recover: boolean) {
  const plan = imageOrderPlan(run.splitTotal ?? 0, run.profile.imageLimit)
  const sent = attempted(source)
  if (sent < 0 || !plan?.split || run.imageCount !== 1 || sent > plan.total || sent > 0 !== recover)
    throw new Error('请重新核对分张计划')
  return recover ? sent : plan.total
}

async function refreshOrders({ run, source }: Batch, active: () => boolean, rows: ImageOrder[]) {
  if (!run.writeback || !active() || !rows.length || !attempted(source)) return []
  const response = await nodeOrder(run.workspaceId, run.canvas.id, { action: 'resume' })
  if (!active()) return []
  const changes = response.results.filter((row) => row.version !== null && row.version > run.canvas.version)
  if (changes.length) {
    const own = changes.every((row) => rows.some((item) => item.id === row.id && item.output === row.output))
    await run.onWritten?.(own ? changes.map((row) => row.version!) : undefined)
  }
  return response.errors
}

export async function runImageOrders(
  batch: Batch,
  recover: boolean,
  active: () => boolean,
  show: (index: number, result: ImageOrder) => void,
) {
  const checkedTotal = checkedCount(batch, recover)
  const rows: ImageOrder[] = []
  let failure: unknown
  try {
    await executeOrders(
      batch,
      recover,
      active,
      (index, result) => {
        rows[index] = result
        if (index + 1 < checkedTotal) show(index, result)
      },
      checkedTotal,
    )
  } catch (e) {
    failure = e
  }
  // 最后一张在写回完成后才展示，刷新时不会读到部分写回的中间版本。
  const errors = await refreshOrders(batch, active, rows)
  if (!active()) return
  if (rows.length === checkedTotal) show(checkedTotal - 1, rows[checkedTotal - 1]!)
  if (failure) throw failure
  if (errors.length) throw Error(errors.join('，'))
}

export async function retryImage({ run, actor }: Batch, failed: ImageOrder) {
  if (failed.status !== 'failed' || !run.writeback) throw Error('只可重试已失败的分张任务')
  const identity = await fetchActor()
  if (identity !== actor) throw Error('当前用户已变化')
  return runNode({ ...run, regeneration: 'retry-' + failed.id })
}
