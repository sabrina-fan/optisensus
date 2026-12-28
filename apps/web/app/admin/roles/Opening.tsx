import { DefinitionTarget } from './DefinitionTarget.tsx'
import { workbenchNames } from '../../../lib/workbench-names.ts'
import { id, labels, role, rows, type Bench } from './access.ts'
import { update } from './actions.ts'
import { Submit } from './Submit.tsx'
import styles from './roles.module.css'

type Target = { space: string; workbench: Bench; platform: boolean; entitlementId: string }
function Scope({ scope }: { scope: Target }) {
  return (
    <>
      <input type="hidden" name="space" value={scope.space} />
      <input type="hidden" name="workbench" value={scope.workbench} />
      <input type="hidden" name="entitlementId" value={scope.entitlementId} />
      {!scope.platform && <input type="hidden" name="only" value={scope.workbench} />}
    </>
  )
}
function Assignment({ scope, member }: { scope: Target; member?: Record<string, unknown> }) {
  const current = member ? role(member.role) : undefined
  const user = member ? id(member.userId) : undefined
  if (!scope.platform && current === 'admin')
    return (
      <div className={styles.item}>
        <code>{user}</code>工作台管理员
      </div>
    )
  return (
    <form action={update} data-user={user}>
      <Scope scope={scope} />
      <input type="hidden" name="action" value="assign" />
      {user ? (
        <>
          <input type="hidden" name="userId" value={user} />
          <code>{user}</code>
        </>
      ) : (
        <label>
          授权邮箱
          <input type="email" name="email" required />
        </label>
      )}
      <label>
        个人角色
        <select name="role" defaultValue={current ?? 'viewer'}>
          <option value="viewer">{labels.viewer}</option>
          <option value="member">{labels.member}</option>
          {scope.platform && <option value="admin">{labels.admin}</option>}
          {member && <option value="remove">撤销权限</option>}
        </select>
      </label>
      <Submit label={member ? '保存角色' : '授予权限'} />
    </form>
  )
}
type Props = Omit<Target, 'entitlementId'> & { row: Record<string, unknown> | undefined }
export function Opening({ row, platform, space, workbench }: Props) {
  const scope = { platform, space, workbench, entitlementId: row ? id(row.entitlementId) : '' }
  return (
    <section data-testid={'opening-' + workbench}>
      <h2>
        {workbenchNames[workbench]} · {workbench.toUpperCase()}
      </h2>
      {platform && (
        <form action={update}>
          <Scope scope={scope} />
          <input type="hidden" name="action" value="opening" />
          <span>{row ? '已开通' : '未开通'}</span>
          <Submit
            label={row ? '关闭工作台' : '开通工作台'}
            {...(row ? { warning: '关闭后所有成员失去本台访问权，重新开通也不会继承。确认关闭？' } : {})}
          />
        </form>
      )}
      {row && (
        <>
          {platform && (
            <>
              <DefinitionTarget space={space} workbench={workbench} />
              <Assignment scope={scope} />
            </>
          )}
          {rows(row.members).map((member) => (
            <Assignment key={id(member.userId) + role(member.role)} member={member} scope={scope} />
          ))}
          {!platform && (
            <a
              href={
                '/workbench/settings/models?workspaceId=' +
                encodeURIComponent(space) +
                '&workbench=' +
                workbench
              }
            >
              本台模型配置
            </a>
          )}
        </>
      )}
    </section>
  )
}
