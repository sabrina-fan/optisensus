import { rm } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { loginAndOpenLibrary } from './support/cy-002-library-web-flow.mts'
import {
  createCy002Fixtures,
  uploadInitialFolder,
  verifyAutoSelection,
  verifyReselectionAndPartialUpload,
  verifySingleFileReuse,
} from './support/cy-002-library-scenarios.mts'
import {
  cy002Screenshot,
  startCy002WebServices,
  type Cy002WebServices,
} from './support/cy-002-library-web-services.mts'
import { jobCard } from './support/cy-002-library-web-flow.mts'

let services: Cy002WebServices

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startCy002WebServices()
})

test.afterAll(async () => {
  await services?.close()
})

test('CY-002 网页选择文件与文件夹、重选比对按需上传并复现自动选镜', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const fixture = await createCy002Fixtures()
  try {
    await loginAndOpenLibrary(page, services)
    await verifySingleFileReuse(page, services, fixture)
    await uploadInitialFolder(page, services, fixture)
    await verifyReselectionAndPartialUpload(page, services, fixture)
    await cy002Screenshot(page, '01-library-reselect-compare.png')
    const pendingJob = await verifyAutoSelection(page, fixture)
    await cy002Screenshot(page, '02-library-auto-selection.png')
    await jobCard(page, pendingJob).getByTestId('job-cancel').click()
    await expect(jobCard(page, pendingJob)).toHaveAttribute('data-status', 'cancelled')
    expect(blocked).toEqual([])
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})
