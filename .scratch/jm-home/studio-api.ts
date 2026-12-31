import { bindBusinessHost } from '../../apps/web/lib/business-api/host.ts'
import type { WorkbenchDetail } from '../../apps/web/lib/workbench-model.ts'
import { narration, form as narrationForm } from '../../apps/web/lib/business-api/jm.ts'
import { asRecord } from '../../apps/web/lib/identity-client.ts'
import { startTaskCreation } from '../../apps/web/lib/narration-create-intent.ts'
import { snapshotFromState } from '../../apps/web/lib/narration-draft-model.ts'
import { parseDraftSnapshot } from '../../apps/web/lib/narration-draft-parse.ts'
import type { NarrationForm } from '../../apps/web/lib/narration-form.ts'
import type { JmTask, JmVideoModel } from '../../apps/web/lib/narration-types.ts'

const { emptyNarrationForm, formFromTask, selectModelInForm, selectedModelOf } = narrationForm

function formFor(task: JmTask | null, models: readonly JmVideoModel[]) {
  if (task && task.kind !== 'narration') throw new Error('请在场景带看中编辑此任务')
  if (task) return formFromTask(task, models)
  const profile = models.find((model) => model.available && model.profileKey === 'video-generation')
  return selectModelInForm(emptyNarrationForm(), profile?.profileKey ?? '', models)
}

function quickForm(form: NarrationForm, models: readonly JmVideoModel[]) {
  const model = selectedModelOf(models, form.modelProfileKey)
  if (!model) return form
  const values = { ...form.parameterValues }
  if (model.parameters.prompt?.required && !values.prompt)
    values.prompt = form.scene || form.script || '连续口播'
  if (model.parameters.durationSec?.required && !values.durationSec) values.durationSec = '5'
  return { ...form, parameterValues: values }
}

function requireWriteAccess(detail: WorkbenchDetail, workspaceId: string, projectId: string) {
  if (
    detail.workbench !== 'jm' ||
    detail.workspace?.id !== workspaceId ||
    !detail.canWrite ||
    detail.role === 'viewer' ||
    !detail.projects.some((item) => item.id === projectId && item.canWrite)
  )
    throw new Error('请核对当前账号和口播项目权限')
}

async function readContext(lifetime: AbortSignal) {
  const response = await fetch('/studio-context', {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.any([lifetime, AbortSignal.timeout(15000)]),
  })
  const context = response.ok ? asRecord(await response.json()) : undefined
  lifetime.throwIfAborted()
  const detail = context?.detail as WorkbenchDetail | undefined
  if (
    !context ||
    typeof context.workspaceId !== 'string' ||
    typeof context.projectId !== 'string' ||
    typeof context.assets !== 'string' ||
    typeof context.actor !== 'string' ||
    !detail
  )
    throw new Error('请核对当前账号和口播项目权限')
  requireWriteAccess(detail, context.workspaceId, context.projectId)
  const { workspaceId, projectId, actor, assets } = context
  return { workspaceId, projectId, actor, assets, detail }
}

function pendingDraft(actor: string, workspaceId: string, projectId: string) {
  // 只暂存待核对的新稿表单。创建标识由共享 save 管理，显式另建才重置。
  const pending = 'jm:studio:pending:' + JSON.stringify([actor, workspaceId, projectId])
  return {
    start() {
      try {
        startTaskCreation({ workspaceId, projectId, actor }, 'narration')
        sessionStorage.removeItem(pending)
      } catch {
        throw new Error('无法另建新稿，请核对账号和浏览器存储。')
      }
    },
    remember(form: NarrationForm) {
      const snapshot = snapshotFromState({ form, segments: [], prompts: null })
      try {
        sessionStorage.setItem(pending, JSON.stringify(snapshot))
      } catch {
        throw new Error('无法暂存新稿，尚未提交。请检查浏览器存储后重试。')
      }
    },
    restore() {
      const raw = sessionStorage.getItem(pending)
      if (!raw) return
      const snapshot = parseDraftSnapshot(JSON.parse(raw))
      if (snapshot?.form.kind !== 'narration') throw new Error('新稿恢复失败，请先核对任务列表')
      return snapshot.form
    },
    forget() {
      sessionStorage.removeItem(pending)
    },
  }
}

export async function connect(lifetime: AbortSignal, clear: () => void) {
  const { workspaceId, projectId, actor, assets, detail } = await readContext(lifetime)
  const creation = pendingDraft(actor, workspaceId, projectId)
  const host = bindBusinessHost({ actor, detail, projectId, clear, onLoss: clear })
  lifetime.addEventListener('abort', host.release, { once: true })
  const project = narration.createNarrationApi(workspaceId, projectId)

  // 业务错误也要先核验再交给界面。核验失败则由宿主释放项目。
  async function checked<T>(read: () => Promise<T>): Promise<T> {
    let result: { value: T } | { error: unknown } | undefined
    await host.run(
      async () => {
        try {
          return { value: await read() }
        } catch (error) {
          return { error }
        }
      },
      (outcome) => {
        result = outcome
      },
    )
    host.signal.throwIfAborted()
    if (!result) throw new Error('项目核验失败')
    if ('error' in result) throw result.error
    return result.value
  }

  async function grant(id: string, compositionId: string, purpose: 'preview' | 'download') {
    const grant = await checked(() => project.readGrant(id, compositionId, purpose))
    if (new URL(grant.url).origin !== new URL(assets).origin)
      throw new Error('成片授权地址与当前测试环境不匹配')
    return checked(async () => {
      const media = await fetch(grant.url, {
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.any([host.signal, AbortSignal.timeout(60000)]),
      })
      if (!media.ok) throw new Error('成片授权已过期，请重新打开')
      return media.blob()
    })
  }

  const studio =
    '/workbench/jm/projects/' +
    encodeURIComponent(projectId) +
    '/narration?workspaceId=' +
    encodeURIComponent(workspaceId)
  await checked(async () => undefined)
  return { ...project, studio, formFor, selectModelInForm, quickForm, grant, checked, creation }
}
