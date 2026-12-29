import { managesBudget } from './workflow-budget-access.ts'
import { WorkflowBudget } from './WorkflowBudget.tsx'
import { MemberIdentity } from './MemberIdentity.tsx'
import { DefinitionTarget } from './DefinitionTarget.tsx'
import { workbenchNames } from '../../../lib/workbench-names.ts'
import { id, labels, role, rows, type Bench } from './access.ts'
import { update } from './actions.ts'
import { Submit } from './Submit.tsx'
import styles from './roles.module.css'

type Target = { space: string; workbench: Bench; platform: boolean; entitlementId: string }
function Scope(scope: Target) {
  return (
    <>
      <input type="hidden" name="space" value={scope.space} />
      <input type="hidden" name="workbench" value={scope.workbench} />
      <input type="hidden" name="entitlementId" value={scope.entitlementId} />
      {!scope.platform && <input type="hidden" name="only" value={scope.workbench} />}
    </>
  )
}
function RoleSelect({
  platform,
  current,
}: {
  platform: boolean
  current: ReturnType<typeof role> | undefined
}) {
  return (
    <label>
      个人角色
      <select name="role" defaultValue={current ?? 'viewer'}>
        <option value="viewer">{labels.viewer}</option>
        <option value="member">{labels.member}</option>
        {platform && <option value="admin">{labels.admin}</option>}
        {current && <option value="remove">撤销权限</option>}
      </select>
    </label>
  )
}
function Assignment({ member, ...scope }: Target & { member?: Record<string, unknown> }) {
  const account =
    member && ({ userId: id(member.userId), name: member.name, role: role(member.role) } as const)
  if (account && !scope.platform && account.role === 'admin')
    return (
      <div className={styles.item}>
        <MemberIdentity userId={account.userId} name={account.name} />
        工作台管理员
      </div>
    )
  return (
    <form
      className={[styles.form, styles.assignment, account && styles.member].filter(Boolean).join(' ')}
      action={update}
      data-user={account?.userId}
    >
      <Scope {...scope} />
      <input type="hidden" name="action" value="assign" />
      {account ? (
        <>
          <input type="hidden" name="userId" value={account.userId} />
          <MemberIdentity userId={account.userId} name={account.name} />
        </>
      ) : (
        <label>
          授权邮箱
          <input type="email" name="email" required />
        </label>
      )}
      <RoleSelect platform={scope.platform} current={account?.role} />
      <Submit label={account ? '保存角色' : '授予权限'} />
    </form>
  )
}
type Props = Omit<Target, 'entitlementId'> & { row: Record<string, unknown> | undefined }
async function BudgetEntry({ scope, members }: { scope: Target; members: unknown }) {
  if (!(await managesBudget(scope))) return null
  const creators = rows(members)
    .filter((m) => m.role === 'admin' || m.role === 'member')
    .map((m) => ({ userId: id(m.userId), name: typeof m.name === 'string' ? m.name : '' }))
  return <WorkflowBudget key={scope.entitlementId} scope={scope} members={creators} />
}
export function Opening({ row, platform, space, workbench }: Props) {
  const scope = { platform, space, workbench, entitlementId: row ? id(row.entitlementId) : '' }
  return (
    <section data-testid={'opening-' + workbench}>
      <header>
        <h2>
          {workbenchNames[workbench]} · {workbench.toUpperCase()}
        </h2>
        {platform && (
          <form className={styles.form + ' ' + styles.opening} action={update}>
            <Scope {...scope} />
            <input type="hidden" name="action" value="opening" />
            <span>{row ? '已开通' : '未开通'}</span>
            <Submit
              label={row ? '关闭工作台' : '开通工作台'}
              {...(row ? { warning: '关闭后所有成员失去本台访问权，重新开通也不会继承。确认关闭？' } : {})}
            />
          </form>
        )}
      </header>
      {row && (
        <>
          {platform && (
            <>
              <DefinitionTarget space={space} workbench={workbench} />
              <Assignment {...scope} />
            </>
          )}
          {!platform && <BudgetEntry scope={scope} members={row.members} />}
          {rows(row.members).map((member) => (
            <Assignment key={id(member.userId) + role(member.role)} member={member} {...scope} />
          ))}
          {!platform && (
            <a
              className={styles.models}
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
