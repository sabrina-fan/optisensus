import type { Page } from '@playwright/test'
import { runQaStepwiseBook } from './qa-cy-book-flow.mts'
import {
  readAutoFilmArtifact,
  runQaAutoBatch,
  runQaFreeCreation,
  type QaAutoBatch,
  type QaFreeRun,
} from './qa-cy-book-batch.mts'
import { verifyQaBatchUiPersisted } from './qa-cy-book-batch-ui.mts'
import {
  createQaStepwiseProject,
  editQaStepwiseProject,
  verifyQaProjectAfterWindows,
} from './qa-cy-book-projects.mts'
import { checkQaWorkbenchIsolation } from './qa-cy-isolation.mts'
import { runQaWindowsCrossMachine } from './qa-cy-windows.mts'
import { sha256Hex } from './qa-cy-media-checks.mts'
import { qaCreateProject, type QaCyServices } from './qa-cy-web-services.mts'

type CrossMachineInput = {
  page: Page
  services: QaCyServices
  batch: QaAutoBatch
  free: QaFreeRun
  stepProjectId: string
}

async function runCrossMachine(input: CrossMachineInput): Promise<Record<string, unknown>> {
  if (process.env.QA_CY_WINDOWS !== '1' || process.env.QA_CY_SKIP_WINDOWS === '1') {
    return { skipped: true, reason: 'Windows 跨机验收需要显式启用 QA_CY_WINDOWS=1' }
  }
  const { page, services, batch, free, stepProjectId } = input
  const windows = await runQaWindowsCrossMachine({
    webBase: services.webBase,
    platformUrl: services.platform.url,
    workspaceId: services.workspaceId,
    email: services.email,
    password: services.password,
    projects: [
      {
        label: 'stepwise',
        projectId: stepProjectId,
        currentRevision: 1,
        nextRevision: 2,
        marker: '（Windows 分步续编）',
      },
      {
        label: 'auto',
        projectId: batch.autoProjects.completed,
        currentRevision: 0,
        nextRevision: 1,
        marker: '（Windows 自动续编）',
      },
    ],
    evidencePrefix: 'windows',
  })
  const stepAfter = await verifyQaProjectAfterWindows({
    page,
    services,
    projectId: stepProjectId,
    expectedRevision: 2,
    expectedMarker: '（Windows 分步续编）',
    expectedReplacements: 1,
    screenshotName: 'project-03-stepwise-reloaded.png',
  })
  const autoAfter = await verifyQaProjectAfterWindows({
    page,
    services,
    projectId: batch.autoProjects.completed,
    expectedRevision: 1,
    expectedMarker: '（Windows 自动续编）',
    expectedReplacements: 0,
    screenshotName: 'project-03-auto-reloaded.png',
  })
  return {
    windows,
    stepwiseAfter: stepAfter.state,
    autoAfter: autoAfter.state,
    freeRunId: free.runId,
  }
}

type StepwisePart = {
  stepwise: Awaited<ReturnType<typeof runQaStepwiseBook>>
  stepProject: Awaited<ReturnType<typeof createQaStepwiseProject>>
  stepEdit: Awaited<ReturnType<typeof editQaStepwiseProject>>
}

type FreeBatchPart = {
  free: Awaited<ReturnType<typeof runQaFreeCreation>>
  batch: QaAutoBatch
  autoFilm: { bytes: Buffer; sha256: string; playbackUrl: string }
}

async function prepareStepwisePart(
  page: Page,
  services: QaCyServices,
  projectId: string,
): Promise<StepwisePart> {
  const stepwise = await runQaStepwiseBook(page, services, projectId)
  const stepProject = await createQaStepwiseProject({
    page,
    services,
    bookId: stepwise.ctx.bookId,
    exportId: stepwise.secondExportId,
    filmBytes: stepwise.secondFilm,
  })
  const stepEdit = await editQaStepwiseProject({ page, services, project: stepProject })
  return { stepwise, stepProject, stepEdit }
}

async function prepareFreeBatchPart(
  page: Page,
  services: QaCyServices,
  projectId: string,
): Promise<FreeBatchPart> {
  const free = await runQaFreeCreation(page, services, projectId)
  const batch = await runQaAutoBatch(services, free.book.bookId, free.book.draftId)
  const autoFilm = await readAutoFilmArtifact(services, free.book.bookId, batch.exportIds.completed)
  await verifyQaBatchUiPersisted(page, services, {
    projectId,
    bookId: free.book.bookId,
    draftId: free.book.draftId,
    freeRunId: free.free.runId,
    freeExportId: free.free.exportId,
    completedRunId: batch.doneItemBefore.runId ?? '',
    completedExportId: batch.exportIds.completed,
    retriedRunId: batch.retried.items[0]?.runId ?? '',
    retriedExportId: batch.exportIds.retried,
  })
  return { free, batch, autoFilm }
}

function reportOf(
  input: StepwisePart &
    FreeBatchPart & { isolation: Record<string, unknown>; cross: Record<string, unknown> },
): Record<string, unknown> {
  const { stepwise, stepProject, stepEdit, free, batch, autoFilm, isolation, cross } = input
  return {
    isolation,
    stepwise: {
      bookId: stepwise.ctx.bookId,
      draftId: stepwise.ctx.draftId,
      firstExportId: stepwise.ctx.firstExportId,
      secondExportId: stepwise.secondExportId,
      audioSha256: stepwise.ctx.audioSha,
      firstFilmSha256: stepwise.ctx.firstHashes.film,
      secondFilmSha256: sha256Hex(stepwise.secondFilm),
      oldZipSha256: stepwise.ctx.firstHashes.zip,
    },
    stepProject: {
      sourceProjectId: stepProject.sourceProjectId,
      targetProjectId: stepProject.targetProjectId,
      revisionAfterFirstEdit: Number(stepEdit.state.currentRevision),
      subtitleAfterReload: stepEdit.subtitle,
    },
    free: {
      bookId: free.book.bookId,
      draftId: free.book.draftId,
      runId: free.free.runId,
      exportId: free.free.exportId,
      filmVersionId: free.free.filmVersionId,
      autoFilmSha256: autoFilm.sha256,
      autoFilmPlaybackPath: autoFilm.playbackUrl,
      modelId: free.free.modelId,
      pricingRuleId: free.free.pricingRuleId,
    },
    batch: {
      batchId: batch.batch.id,
      initialStatus: batch.batch.status,
      retriedStatus: batch.retried.status,
      failedRunId: batch.failedRunId,
      completedItemBefore: batch.doneItemBefore,
      retriedItem: batch.retried.items[0],
      autoProjects: batch.autoProjects,
      exportIds: batch.exportIds,
      filmVersionIds: batch.filmVersionIds,
    },
    crossMachine: cross,
  }
}

export async function runQaBookAcceptance(
  page: Page,
  services: QaCyServices,
): Promise<Record<string, unknown>> {
  const project = await qaCreateProject(services, 'QA-CY 图书全链路项目')
  const isolation = await checkQaWorkbenchIsolation(page, services)
  const stepPart = await prepareStepwisePart(page, services, project.id)
  const freePart = await prepareFreeBatchPart(page, services, project.id)
  const cross = await runCrossMachine({
    page,
    services,
    batch: freePart.batch,
    free: freePart.free.free,
    stepProjectId: stepPart.stepProject.targetProjectId,
  })
  return reportOf({ isolation, ...stepPart, ...freePart, cross })
}
