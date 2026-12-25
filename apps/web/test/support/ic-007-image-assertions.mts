import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { permissionApiRequest } from './permissions-web-api.mts'
import type { ImageCreationRuntime } from './ic-007-image-runtime.mts'
import type { ArchivedArtifactView } from './ic-007-image-flow.mts'

type AssetVersionView = {
  versionId: string
  sha256: string
  byteSize: number
  contentType: string
  versionNumber: number
}

type ProjectAssetView = {
  id: string
  name: string
  category: string
  purpose: string
  status: string
  currentVersion: AssetVersionView | null
}

function projectAssetsPath(runtime: ImageCreationRuntime): string {
  return `/v1/workbench/workspaces/${runtime.workspaceId}/workbenches/ic/projects/${runtime.projectId}/assets`
}

export async function listProjectAssets(runtime: ImageCreationRuntime): Promise<ProjectAssetView[]> {
  const response = await permissionApiRequest(runtime.services.apiBase, projectAssetsPath(runtime), {
    cookie: runtime.owner.cookie,
  })
  assert.equal(response.status, 200, response.text)
  assert.equal(response.body.status, 'ok')
  assert.ok(Array.isArray(response.body.assets))
  return response.body.assets as ProjectAssetView[]
}

export async function assertArchivedAssets(
  runtime: ImageCreationRuntime,
  artifacts: readonly ArchivedArtifactView[],
): Promise<void> {
  const assets = await listProjectAssets(runtime)
  const assetIds = new Set<string>()
  for (const artifact of artifacts) {
    assert.equal(assetIds.has(artifact.assetId), false, '归档资产不应重复')
    assetIds.add(artifact.assetId)
    const asset = assets.find((item) => item.id === artifact.assetId)
    assert.ok(asset, `项目素材应包含归档资产 ${artifact.assetId}`)
    assert.equal(asset.name, artifact.assetName)
    assert.equal(asset.category, 'image')
    assert.equal(asset.purpose, 'output')
    assert.equal(asset.status, 'active')
    assert.ok(asset.currentVersion)
    assert.equal(asset.currentVersion.versionId, artifact.versionId)
    assert.equal(asset.currentVersion.sha256, artifact.digest)
    assert.equal(asset.currentVersion.contentType, artifact.mediaType)
    assert.equal(asset.currentVersion.byteSize, Number(artifact.byteSize))
    assert.equal(asset.currentVersion.versionNumber, 1)
  }
}

export async function expectNoArchivedArtifacts(page: Page): Promise<void> {
  await expect(page.getByTestId('image-task-result')).toHaveCount(0)
  await expect(page.getByTestId('image-archived-artifact')).toHaveCount(0)
}

export async function expectFailedTask(page: Page, code: string): Promise<void> {
  await expect(page.getByTestId('image-creation-status')).toHaveAttribute('data-state', 'error')
  await expect(page.getByTestId('image-creation-status')).toHaveAttribute('data-code', code)
  await expect(page.getByTestId('image-task-status')).toHaveAttribute('data-status', 'failed')
  const error = page.getByTestId('image-task-error')
  await expect(error).toHaveAttribute('data-code', code)
  await expect(error).toContainText(code)
  await expectNoArchivedArtifacts(page)
}

export async function expectReadonlyWorkbench(page: Page): Promise<void> {
  const workbench = page.getByTestId('image-creation-workbench')
  await expect(workbench).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('image-permission')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('image-permission')).toContainText('只读')
  for (const testId of [
    'image-prompt-input',
    'image-profile-select',
    'image-aspect-ratio-select',
    'image-count-input',
    'image-reference-file-input',
    'image-generate-button',
  ]) {
    await expect(page.getByTestId(testId)).toBeDisabled()
  }
  const assetButtons = page.getByTestId('image-asset-option')
  const count = await assetButtons.count()
  expect(count).toBeGreaterThan(0)
  for (let index = 0; index < count; index += 1) {
    await expect(assetButtons.nth(index)).toBeDisabled()
  }
}
