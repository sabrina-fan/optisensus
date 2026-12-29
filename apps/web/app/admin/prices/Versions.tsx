import type { ReactNode, RefObject } from 'react'
import {
  bases,
  inputs,
  units,
  type PriceHistory,
  type PriceVersion,
} from '../../../lib/model-settings-prices.ts'
import styles from './Versions.module.css'

type VersionActions = {
  history: PriceHistory
  busy: boolean
  edit: (row: PriceVersion, enabled: boolean, button: HTMLButtonElement) => void
}

const columns = [
  '版本 / 生效时间',
  '渠道 / 模型',
  '规格 / 输入',
  '单价 / 计价单位',
  '估算 / 最低单位',
  '来源 / 状态',
  '操作',
]

function VersionCell({ column, children }: { column: number; children: ReactNode }) {
  return (
    <td>
      <span aria-hidden="true" className={styles.column}>
        {columns[column]}
      </span>
      {children}
    </td>
  )
}

function VersionRow({ row, history, edit, busy }: VersionActions & { row: PriceVersion }) {
  return (
    <tr>
      <VersionCell column={0}>
        <strong>{row.priceVersion}</strong>
        <br />
        {row.effectiveAt.slice(0, 10)}
        <br />
        {row.effectiveAt.slice(11, -1)}
      </VersionCell>
      <VersionCell column={1}>
        {row.channel}
        <br />
        {row.modelId}
      </VersionCell>
      <VersionCell column={2}>
        {row.resolution}
        <br />
        {inputs[row.inputType]}
      </VersionCell>
      <VersionCell column={3}>
        <strong>¥{row.amount}</strong>
        <br />每 {row.perUnits} {units[row.unit]}
      </VersionCell>
      <VersionCell column={4}>
        {bases[row.estimateBasis]} {row.estimateUnits}
        <br />
        最低 {row.minimumUnits}
      </VersionCell>
      <VersionCell column={5}>
        {row.priceSource === 'admin' ? '管理员估价' : '供应商报价'}
        <br />
        {row.enabled ? '已启用' : '已停用'}
      </VersionCell>
      <td>
        {row.priceSource === 'admin' && row.channel === history.channel && row.modelId === history.modelId ? (
          <div>
            <button type="button" disabled={busy} onClick={(event) => edit(row, true, event.currentTarget)}>
              更新
            </button>
            {row.enabled && (
              <button
                type="button"
                disabled={busy}
                onClick={(event) => edit(row, false, event.currentTarget)}
              >
                停用
              </button>
            )}
          </div>
        ) : (
          '只读'
        )}
      </td>
    </tr>
  )
}

export function Versions({
  history,
  busy,
  edit,
  jump,
  headingRef,
}: VersionActions & {
  jump: (button: HTMLButtonElement) => void
  headingRef: RefObject<HTMLHeadingElement | null>
}) {
  return (
    <section aria-busy={busy || undefined}>
      <div className={styles.listHead}>
        <h2 ref={headingRef} tabIndex={-1}>
          价格版本 · {history.prices.length}
        </h2>
        <button className={styles.jump} disabled={busy} type="button" onClick={(e) => jump(e.currentTarget)}>
          前往估价表单
        </button>
      </div>
      {!history.prices.length ? (
        <p>此档案暂无价格版本。</p>
      ) : (
        <div className={styles.history}>
          <table>
            <caption>按生效时间倒序展示，时间为 UTC。启停状态仅表示该版本的设置。</caption>
            <thead>
              <tr>
                {columns.map((title) => (
                  <th scope="col" key={title}>
                    {title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {history.prices.map((row) => (
                <VersionRow key={row.priceVersion} row={row} history={history} busy={busy} edit={edit} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
