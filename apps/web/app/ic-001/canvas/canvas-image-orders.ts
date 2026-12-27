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

export async function runImageOrders(
  batch: Batch,
  recover: boolean,
  active: () => boolean,
  show: (index: number, result: ImageOrder) => void,
) {
  const { run, source, actor } = batch
  const end = checkedCount(batch, recover)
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
