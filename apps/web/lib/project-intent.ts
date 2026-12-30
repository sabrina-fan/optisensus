import { refreshDeniedAccess } from './access-refresh.ts'
import { asRecord, readJsonRecord } from './identity-client.ts'
import { createProject, readSession } from './workspace-client.ts'
import type { WorkbenchKind } from './workbench-model.ts'

type Pending = { account: string; workspaceId: string; workbench: WorkbenchKind; name: string; key: string }
type Result = { id: string } | { error: string } | { busy: true }
type AttemptResult = { result: Result; retainKey: boolean }

async function currentAccount() {
  const response = await readSession().catch(() => undefined)
  if (!response?.ok) return
  const payload = await readJsonRecord(response)
  const id = asRecord(payload?.user)?.id
  return payload?.status === 'ok' && typeof id === 'string' && id.trim() ? id : undefined
}

function unconfirmed(): AttemptResult {
  return { result: { error: '未能确认创建结果，可直接重试或先查看项目列表。' }, retainKey: true }
}

function conflictMessage(code: unknown) {
  if (code === 'PROJECT_CREATE_CONFLICT') return '该请求已用于其他项目名称，请先核对项目列表。'
  if (code === 'PROJECT_CREATE_DELETED') return '该请求对应的项目已删除。如需另建，请取消后重新创建。'
  return '创建请求冲突，请先核对项目列表。'
}

function failureMessage(status: number) {
  if (status === 401) return '登录已过期，请重新登录。'
  if (status === 403 || status === 404) return '当前工作台已不可写，请刷新后查看权限。'
  return '无法创建项目，请稍后重试。'
}

async function failure(response: Response): Promise<AttemptResult> {
  if (response.status === 409) {
    const code = (await readJsonRecord(response))?.code
    return { result: { error: conflictMessage(code) }, retainKey: true }
  }
  if (response.status === 403) refreshDeniedAccess(response, await readJsonRecord(response))
  return {
    result: { error: failureMessage(response.status) },
    retainKey: response.status >= 500 || response.status === 408,
  }
}

async function created(response: Response): Promise<AttemptResult> {
  if (response.status !== 201) return unconfirmed()
  const payload = await readJsonRecord(response)
  const id = asRecord(payload?.project)?.id
  if (payload?.status === 'ok' && typeof id === 'string' && /^prj_[\w-]+$/u.test(id)) {
    return { result: { id }, retainKey: false }
  }
  return unconfirmed()
}

async function send(attempt: Pending): Promise<AttemptResult> {
  const { workspaceId, workbench, name, key } = attempt
  const response = await createProject(workspaceId, workbench, name, key).catch(() => undefined)
  if (!response) return unconfirmed()
  return response.ok ? created(response) : failure(response)
}

function verifiedAccount(account: string | undefined, pending: Pending | undefined) {
  return account && (!pending || pending.account === account) ? account : undefined
}

function matchesPending(
  pending: Pending | undefined,
  account: string,
  workspaceId: string,
  workbench: WorkbenchKind,
  name: string,
): pending is Pending {
  return (
    pending !== undefined &&
    pending.account === account &&
    pending.workspaceId === workspaceId &&
    pending.workbench === workbench &&
    pending.name === name
  )
}

function nextAttempt(
  pending: Pending | undefined,
  account: string,
  workspaceId: string,
  workbench: WorkbenchKind,
  name: string,
): Pending {
  if (matchesPending(pending, account, workspaceId, workbench, name)) return pending
  return { account, workspaceId, workbench, name, key: crypto.randomUUID() }
}

// 每个表单独享一个实例。取消或明确另建（包括同名项目）时调用 reset。
export function createProjectIntent() {
  let busy = false
  let pending: Pending | undefined

  async function submit(workspaceId: string, workbench: WorkbenchKind, input: string): Promise<Result> {
    if (busy) return { busy: true }
    const name = input.trim()
    if (!name) return { error: '请输入项目名称。' }
    busy = true
    try {
      const account = verifiedAccount(await currentAccount(), pending)
      if (!account) {
        return { error: '无法确认原登录账号，请刷新后再创建。' }
      }
      if (!crypto.randomUUID) return { error: '无法生成创建标识，请使用安全连接。' }
      const attempt = nextAttempt(pending, account, workspaceId, workbench, name)
      const { result, retainKey } = await send(attempt)
      pending = retainKey ? attempt : undefined
      return result
    } finally {
      busy = false
    }
  }

  function reset() {
    if (!busy) pending = undefined
  }
  return { submit, reset }
}
