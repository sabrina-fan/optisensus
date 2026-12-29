import { ResetRequests } from './ResetRequests.tsx'
import { id, read, rows, spacesPath } from './access.ts'
import { update } from './actions.ts'
import { Submit } from './Submit.tsx'
import styles from './roles.module.css'

function Administrator({ grant }: { grant: boolean }) {
  const action = grant ? 'grant' : 'revoke'
  const label = grant ? '任命平台管理员' : '撤销平台管理员'
  return (
    <form
      className={styles.form + ' ' + styles.administrator}
      data-action={action}
      action={update}
      aria-label={label}
    >
      <input type="hidden" name="action" value={action} />
      <div>
        <label htmlFor={action}>{grant ? '任命对象的账号邮箱' : '撤销对象的账号邮箱'}</label>
        <p id={action + '-risk'}>{grant ? '将获得平台管理权' : '将失去平台管理权'}并退出登录。</p>
      </div>
      <input id={action} aria-describedby={action + '-risk'} required type="email" name="email" />
      <Submit label={label} warning={label + '会使目标账号退出登录，确认继续？'} />
    </form>
  )
}
function Accounts() {
  return (
    <details>
      <summary>账号与平台管理员</summary>
      <p>仅为可信用户授予平台管理权。必须保留至少一名有效平台管理员。</p>
      <Administrator grant />
      <Administrator grant={false} />
      <h3>创建账号</h3>
      <form className={styles.form} action={update}>
        <input type="hidden" name="action" value="user" />
        <label>
          姓名
          <input name="name" required />
        </label>
        <label>
          邮箱
          <input type="email" name="email" required />
        </label>
        <label>
          初始密码
          <input type="password" autoComplete="new-password" name="password" required />
        </label>
        <Submit label="创建账号" />
      </form>
    </details>
  )
}
export async function Directory() {
  const result = await read(spacesPath)
  if (!result) return <p role="alert">无法获取空间列表，请刷新重试。</p>
  return (
    <>
      <a href="/admin/prices">视频估价</a>
      <Accounts />
      <ResetRequests />
      <section>
        <h2>工作空间</h2>
        <p>新空间需要先开通工作台，再逐台授予个人权限。</p>
        <form className={styles.form} action={update}>
          <input type="hidden" name="action" value="space" />
          <label>
            空间名称
            <input name="name" required />
          </label>
          <Submit label="新建空间" />
        </form>
        {rows(result.workspaces).map((space) => (
          <a
            key={id(space.id)}
            className={styles.item}
            href={'/admin/roles?space=' + encodeURIComponent(id(space.id))}
          >
            <strong>{String(space.name)}</strong>
            <span>管理授权 →</span>
          </a>
        ))}
      </section>
    </>
  )
}
