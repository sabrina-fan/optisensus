import { MemberIdentity } from './MemberIdentity.tsx'
import { asRecord } from '../../../lib/identity-client.ts'
import { ROLE_LABELS } from '../../../lib/workbench-model.ts'
import { workbenchNames } from '../../../lib/workbench-names.ts'
import { bench, benches, id, labels, read, role, rolePath, rows, spacesPath, type Bench } from './access.ts'
import { update } from './actions.ts'
import { Submit } from './Submit.tsx'
import { Opening } from './Opening.tsx'
import styles from './roles.module.css'

async function Preview({ space }: { space: string }) {
  const plan = await read(rolePath(space) + '/preview')
  if (!plan || !Array.isArray(plan.pendingIds) || !Array.isArray(plan.excluded))
    return <p role="alert">无法取得预览，请重新选择空间。</p>
  return (
    <section>
      <h2>迁移预览</h2>
      <p>仅迁移当前已开通的工作台。空间所有者改为工作台管理员，不获得平台权限。切换后不能恢复旧授权。</p>
      {rows(plan.rows).map((row) => (
        <div className={styles.item} key={id(row.userId) + ':' + id(row.entitlementId)}>
          <MemberIdentity userId={id(row.userId)} name={row.name} />
          <strong>{workbenchNames[bench(row.workbench)]}</strong>
          <span>
            {ROLE_LABELS[row.before === 'owner' ? 'owner' : role(row.before)]} →{' '}
            {row.role === null ? '不授权' : labels[role(row.role)]}
          </span>
        </div>
      ))}
      <p>
        排除账号 {plan.excluded.length} 个，待作废邀请 {plan.pendingIds.length} 个。
      </p>
      {plan.excluded.map((user: unknown) => (
        <p key={id(user)}>{id(user)}</p>
      ))}
      <form key={id(plan.revision)} action={update}>
        <input type="hidden" name="action" value="activate" />
        <input type="hidden" name="space" value={space} />
        <input type="hidden" name="revision" value={id(plan.revision)} />
        <label className={styles.check}>
          <input type="checkbox" required /> 已核对权限差异并同意作废旧邀请
        </label>
        <Submit label="确认切换" />
      </form>
    </section>
  )
}

type Props = { space: string; only: Bench | undefined }
async function Members({ space, only }: Props) {
  const result = await read(rolePath(space))
  if (!result) return <p role="alert">授权状态无法读取，请返回总览。</p>
  const platform = result.platformAdmin === true && !only
  const openings = rows(result.workbenches)
  const visible = benches.filter((key) => !only || key === only)
  return (
    <>
      <h2>{String(asRecord(result.workspace)?.name)}</h2>
      {visible.map((key) => {
        const row = openings.find((item) => item.workbench === key)
        if (!row && !platform) return <p key={key}>无此工作台的管理权限。</p>
        return <Opening key={key} platform={platform} space={space} workbench={key} row={row} />
      })}
    </>
  )
}
export async function Space({ space, only }: Props) {
  if (only) return <Members space={space} only={only} />
  const directory = await read(spacesPath)
  const selected = directory && rows(directory.workspaces).find((item) => item.id === space)
  return (
    <>
      <a href="/admin/roles">← 全部空间</a>
      {!selected ? (
        <p role="alert">空间不存在或无法访问。</p>
      ) : selected.scopedRoles === true ? (
        <Members space={space} only={undefined} />
      ) : (
        <>
          <h2>{String(selected.name)}</h2>
          <Preview space={space} />
        </>
      )}
    </>
  )
}
