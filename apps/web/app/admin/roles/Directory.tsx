import { ResetRequests } from './ResetRequests.tsx'
import { id, read, rows, spacesPath } from './access.ts'
import { update } from './actions.ts'
import { Submit } from './Submit.tsx'
import styles from './roles.module.css'

function Administrator({ grant }: { grant: boolean }) {
  const label = grant ? '任命平台管理员' : '撤销平台管理员'
  return (
    <form action={update} aria-label={label}>
      <input type="hidden" name="action" value={grant ? 'grant' : 'revoke'} />
      <label>
        账号邮箱
        <input required type="email" name="email" />
      </label>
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
      <form action={update}>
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
      <a className={styles.item} href="/admin/prices">
        视频估价
      </a>
      <Accounts />
      <ResetRequests />
      <section>
        <h2>工作空间</h2>
        <p>新空间需要先开通工作台，再逐台授予个人权限。</p>
        <form action={update}>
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
