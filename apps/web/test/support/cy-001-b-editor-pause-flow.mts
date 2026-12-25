import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { readPauseEditorState, type PauseWebServices } from './editor-pause-web-services.mts'
import {
  initializePauseRevisionZero,
  rejectOverlapsAndPrepareRevisionOne,
  togglePauseOnAndVerifyAnalysis,
  verifyOffDefault,
} from './cy-001-b-editor-pause-flow-setup.mts'
import {
  compareInitialAndRevisionOne,
  savePauseOffRevisionTwo,
  saveTrimmedRevisionOne,
  saveUnconfirmedEnabledRevisionThree,
  verifyUncertainReviewRevisionFour,
} from './cy-001-b-editor-pause-flow-revisions.mts'
import {
  verifyInitialRevisionExportFullFilm,
  verifyOldRevisionReadableAndExportable,
} from './cy-001-b-editor-pause-flow-exports.mts'

export async function runPauseTrimBrowserFlow(
  page: Page,
  services: PauseWebServices,
  blocked: string[],
): Promise<void> {
  await initializePauseRevisionZero(page, services)
  await verifyOffDefault(page, services)
  await togglePauseOnAndVerifyAnalysis(page)
  await rejectOverlapsAndPrepareRevisionOne(page, services)
  await saveTrimmedRevisionOne(page, services)
  await compareInitialAndRevisionOne(page)
  await savePauseOffRevisionTwo(page, services)
  await saveUnconfirmedEnabledRevisionThree(page)
  await verifyUncertainReviewRevisionFour(page, services)
  const { firstExportId } = await verifyOldRevisionReadableAndExportable(page, services)
  await verifyInitialRevisionExportFullFilm(page, services, firstExportId)
  const finalState = await readPauseEditorState(services)
  assert.equal(finalState.currentRevision, 4)
  assert.equal(finalState.revisions.length, 5)
  assert.deepEqual(blocked, [])
  await expect(page.getByTestId('editor-error')).toHaveCount(0)
  await expect(page.getByTestId('editor-load-error')).toHaveCount(0)
  await expect(page.getByTestId('editor-asset-error')).toHaveCount(0)
  await expect(page.getByTestId('editor-preview-error')).toHaveCount(0)
  await expect(page.getByTestId('editor-preview-grant-error')).toHaveCount(0)
  await expect(page.getByTestId('editor-pause-error')).toHaveCount(0)
  await expect(page.getByTestId('editor-export-error')).toHaveCount(0)
}
