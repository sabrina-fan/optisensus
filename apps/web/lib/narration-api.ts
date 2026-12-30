import {
  bindNarrationAccess,
  captureNarrationAccess,
  narrationAccess,
  type AccessLoss,
} from './narration-access.ts'
import * as client from './narration-client.ts'
import { fetchJmGeneration } from './jm-generation-client.ts'
import { fetchFinalCompositions, issueFinalCompositionReadGrant } from './jm-final-client.ts'
import { fetchNarrationEditScript } from './narration-round-client.ts'
import { saveNarrationForm } from './narration-save-api.ts'
import { submitQuotedNarrationGeneration } from './narration-generation-api.ts'
import { segmentIssue } from './narration-segment-budget.ts'
import type { JmTaskBudgetMutationResult } from './narration-budget-types.ts'
import type { NarrationForm } from './narration-form.ts'
import type { JmTask, JmVideoModel, NarrationSegmentInput } from './narration-types.ts'

// 一个工作台宿主只展示一个当前项目。切换时立即撤销上一实例。
let releaseCurrent: (() => void) | undefined

export function openNarrationSession(
  workspaceId: string,
  projectId: string,
  actor: string,
  onLoss: (reason: AccessLoss) => void,
) {
  const access = narrationAccess(actor, onLoss)
  releaseCurrent?.()
  const unbind = bindNarrationAccess(client.narrationProjectPath(workspaceId, projectId), access)
  function release() {
    unbind()
    if (releaseCurrent === release) releaseCurrent = undefined
  }
  releaseCurrent = release
  return { check: access.check, release }
}

type NarrationProject = readonly [workspaceId: string, projectId: string]

function createNarrationRunner(project: NarrationProject) {
  const ensureCurrent = captureNarrationAccess(client.narrationProjectPath(...project))
  const pending = new Set<string>()
  return async function run<T>(request: () => Promise<T>, intent?: (string | number | undefined)[]) {
    ensureCurrent()
    const key = intent && JSON.stringify(intent)
    if (key && pending.has(key)) throw new Error('操作正在进行，请勿重复提交')
    if (key) pending.add(key)
    try {
      return await request()
    } finally {
      if (key) pending.delete(key)
      ensureCurrent()
    }
  }
}

async function loadNarrationSnapshot(
  workspaceId: string,
  list: () => ReturnType<typeof client.fetchNarrationTasks>,
) {
  const [models, libraryData, tasks] = await Promise.all([
    client.fetchNarrationModels(workspaceId),
    client.fetchNarrationLibraries(workspaceId),
    list(),
  ])
  return { models, ...libraryData, tasks }
}

export function createNarrationApi(workspaceId: string, projectId: string) {
  const project: NarrationProject = [workspaceId, projectId]
  const run = createNarrationRunner(project)
  const list = () => run(() => client.fetchNarrationTasks(...project))
  return {
    load: () => run(() => loadNarrationSnapshot(workspaceId, list)),
    list,
    task: (id: string) => run(() => client.fetchNarrationTask(...project, id)),
    save: (task: JmTask | null, form: NarrationForm, models: readonly JmVideoModel[], intent?: string) =>
      run(
        () => saveNarrationForm(...project, task, form, models, intent),
        task ? ['save', task.id] : undefined,
      ),
    segments: (task: JmTask, rows: NarrationSegmentInput[]) =>
      run(() => client.saveNarrationSegments(...project, task.id, task.version, rows), ['segments', task.id]),
    plan: (task: JmTask) =>
      run(() => client.planNarrationTask(...project, task.id, task.version), ['plan', task.id]),
    apply: (task: JmTask, libraryId: string) =>
      run(
        () => client.applyNarrationLibrary(...project, task.id, libraryId, task.version),
        ['apply', task.id, libraryId],
      ),
    budget: (id: string) => run(() => client.fetchNarrationBudget(...project, id)),
    generation: (id: string) => run(() => fetchJmGeneration(...project, id)),
    check: (task: JmTask) =>
      run(() => client.generateNarrationTask(...project, task.id, task.version), ['check', task.id]),
    segmentIssue,
    submit: (task: JmTask, segmentIndex: number, quote: JmTaskBudgetMutationResult) =>
      run(
        () => submitQuotedNarrationGeneration({ workspaceId, projectId }, task, segmentIndex, quote),
        ['submit', task.id, segmentIndex],
      ),
    finals: (id: string) => run(() => fetchFinalCompositions(...project, id)),
    readGrant: async (id: string, compositionId: string, purpose: 'preview' | 'download') => {
      if (purpose !== 'preview' && purpose !== 'download') throw new Error('无效的成片授权用途')
      return run(
        () =>
          issueFinalCompositionReadGrant(
            ...project,
            id,
            compositionId,
            purpose === 'preview' ? 'preview' : 'transfer',
          ),
        ['grant', id, compositionId, purpose],
      )
    },
    editScript: (task: JmTask) =>
      run(async () => {
        const file = await fetchNarrationEditScript(...project, task.id)
        if (file.export.task_version !== task.version) throw new Error('任务已更新，请重新打开后导出')
        return file
      }),
  }
}
