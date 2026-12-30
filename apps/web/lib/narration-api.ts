import { bindNarrationAccess, narrationAccess, type AccessLoss } from './narration-access.ts'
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

export function openNarrationSession(
  workspaceId: string,
  projectId: string,
  actor: string,
  onLoss: (reason: AccessLoss) => void,
) {
  const access = narrationAccess(actor, onLoss)
  const release = bindNarrationAccess(client.narrationProjectPath(workspaceId, projectId), access)
  return { check: access.check, release }
}

export function createNarrationApi(workspaceId: string, projectId: string) {
  const project = [workspaceId, projectId] as const
  const list = () => client.fetchNarrationTasks(...project)
  return {
    async load() {
      const [models, libraryData, tasks] = await Promise.all([
        client.fetchNarrationModels(workspaceId),
        client.fetchNarrationLibraries(workspaceId),
        list(),
      ])
      return { models, ...libraryData, tasks }
    },
    list,
    task: (id: string) => client.fetchNarrationTask(...project, id),
    save: (task: JmTask | null, form: NarrationForm, models: readonly JmVideoModel[]) =>
      saveNarrationForm(...project, task, form, models),
    segments: (task: JmTask, rows: NarrationSegmentInput[]) =>
      client.saveNarrationSegments(...project, task.id, task.version, rows),
    plan: (task: JmTask) => client.planNarrationTask(...project, task.id, task.version),
    apply: (task: JmTask, libraryId: string) => client.applyNarrationLibrary(...project, task.id, libraryId),
    budget: (id: string) => client.fetchNarrationBudget(...project, id),
    generation: (id: string) => fetchJmGeneration(...project, id),
    check: (task: JmTask) => client.generateNarrationTask(...project, task.id, task.version),
    segmentIssue,
    submit: (task: JmTask, segmentIndex: number, quote: JmTaskBudgetMutationResult) =>
      submitQuotedNarrationGeneration({ workspaceId, projectId }, task, segmentIndex, quote),
    finals: (id: string) => fetchFinalCompositions(...project, id),
    readGrant: (id: string, compositionId: string, purpose: 'preview' | 'download') =>
      issueFinalCompositionReadGrant(
        ...project,
        id,
        compositionId,
        purpose === 'preview' ? 'preview' : 'transfer',
      ),
    async editScript(task: JmTask) {
      const file = await fetchNarrationEditScript(...project, task.id)
      if (file.export.task_version !== task.version) throw new Error('任务已更新，请重新打开后导出')
      return file
    },
  }
}
