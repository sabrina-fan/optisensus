import { asRecord } from '../../../lib/identity-client.ts'
import type { Data } from './use-media-chat.ts'

function text(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' ? value : '—'
}
export function GenerationResult({ result }: { result: Data }) {
  const orders: unknown[] | undefined = Array.isArray(result.orders) ? result.orders : undefined
  const draft = result.status === 'draft'
  const artifacts: unknown[] = Array.isArray(result.artifacts) ? result.artifacts : []
  return (
    <>
      <p>
        {text(result.profileKey)} · {text(result.modelId)} · v{text(result.configVersion)}
      </p>
      {draft ? (
        <p>已准备草稿，数量 {text(result.count)}。未调用生成模型。</p>
      ) : (
        <>
          {orders ? (
            <BatchSummary orders={orders} count={Number(result.count)} done={artifacts.length} />
          ) : (
            <p>
              归档 {artifacts.length} 份 · 任务 {text(result.taskId)}
            </p>
          )}
          <details>
            <summary>核对用量和归档版本</summary>
            {orders ? (
              <ol>
                {orders.map((value, i) => {
                  const order = asRecord(value)
                  return (
                    <li key={i}>
                      任务 {text(order?.taskId)} · 用量记录 {text(order?.usageId)} · {text(order?.status)}
                    </li>
                  )
                })}
              </ol>
            ) : (
              <p>用量记录 {text(result.usageId)}</p>
            )}
            <ol>
              {artifacts.map((value, i) => {
                const item = asRecord(value)
                return (
                  <li key={i}>
                    {text(item?.mediaType)} · {text(item?.byteSize)} 字节
                    <br />
                    素材 {text(item?.assetId)} · 版本 {text(item?.versionId)}
                    <br />
                    摘要 {text(item?.digest)}
                  </li>
                )
              })}
            </ol>
          </details>
        </>
      )}
      {draft || artifacts.length ? <p>请在下方变更列表单独确认回填，写入后可撤销。</p> : null}
    </>
  )
}

function BatchSummary({ orders, count, done }: { orders: unknown[]; count: number; done: number }) {
  const last = asRecord(orders.at(-1))
  const rejected = last?.code === 'BUDGET_EXCEEDED'
  const sent = orders.length - (rejected ? 1 : 0)
  return (
    <>
      <p>
        共 {count} 张 · 成功 {done} 张 · 未提交 {count - sent} 张
      </p>
      {done < count ? (
        <p>
          第 {orders.length} 笔{last?.status === 'cancelled' ? '已取消' : '失败'}
          {rejected ? '，余额不足' : last?.code ? ' · ' + text(last.code) : null}
        </p>
      ) : null}
    </>
  )
}
