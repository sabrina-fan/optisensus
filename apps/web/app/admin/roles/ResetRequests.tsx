import { id, read, rows } from './access.ts'
import { ResetDecision } from './ResetDecision.tsx'
import styles from './roles.module.css'

export async function ResetRequests() {
  const data = await read('/v1/admin/password-reset-requests')
  const pending = data && rows(data.requests).filter((item) => item.status === 'pending')
  return (
    <section aria-labelledby="reset-review-title">
      <h2 id="reset-review-title">密码重置审核</h2>
      {!pending && <p role="alert">无法获取重置申请，请刷新重试。</p>}
      {pending?.length === 0 && <p>暂无待审核的密码重置申请。</p>}
      {!!pending?.length && <p>请先核实申请人身份。批准后会显示一次性重置链接。</p>}
      {pending?.map((item) => (
        <div className={styles.item} key={id(item.id)}>
          <div>
            <strong>{String(item.email)}</strong>
            <p>
              申请时间{' '}
              {new Date(String(item.requestedAt)).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}
              （北京时间）
            </p>
          </div>
          <ResetDecision id={id(item.id)} email={String(item.email)} />
        </div>
      ))}
    </section>
  )
}
