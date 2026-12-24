import type { Page } from '@playwright/test'
import { IntegrationError } from './safety.mts'

export const RESULT_SELECTOR = '[data-testid="integration-result"]'

export type ResultAttrs = {
  busy: string
  status: string
  ledgerCount: string
  usageId: string
  taskId: string
  executionId: string
  error: string
}

export type Snapshot = {
  identity: { text: string; userId: string }
  workspace: { text: string; id: string }
  workbench: { text: string; key: string }
  project: { text: string; id: string }
  asset: { text: string; id: string }
  versions: { v1: { text: string; versionId: string }; v2: { text: string; versionId: string } }
}

type SnapshotExpectation = {
  email: string
  workspaceId: string
  workbench: string
  projectId: string
}

async function textOf(page: Page, selector: string): Promise<string> {
  const value = await page.locator(selector).first().textContent({ timeout: 10_000 })
  return (value ?? '').trim()
}

export async function attrOf(page: Page, selector: string, name: string): Promise<string> {
  const value = await page.locator(selector).first().getAttribute(name, { timeout: 10_000 })
  return value ?? ''
}

export async function optionalText(page: Page, selector: string): Promise<string> {
  const locator = page.locator(selector)
  if ((await locator.count()) === 0) return ''
  return ((await locator.first().textContent()) ?? '').trim()
}

export async function readResult(page: Page): Promise<ResultAttrs> {
  return {
    busy: await attrOf(page, RESULT_SELECTOR, 'data-busy'),
    status: await attrOf(page, RESULT_SELECTOR, 'data-status'),
    ledgerCount: await attrOf(page, RESULT_SELECTOR, 'data-ledger-count'),
    usageId: await attrOf(page, RESULT_SELECTOR, 'data-usage-id'),
    taskId: await attrOf(page, RESULT_SELECTOR, 'data-task-id'),
    executionId: await attrOf(page, RESULT_SELECTOR, 'data-execution-id'),
    error: await optionalText(page, '[data-testid="integration-error"]'),
  }
}

export async function readSnapshot(page: Page): Promise<Snapshot> {
  return {
    identity: {
      text: await textOf(page, '[data-testid="integration-identity"]'),
      userId: await attrOf(page, '[data-testid="integration-identity"]', 'data-user-id'),
    },
    workspace: {
      text: await textOf(page, '[data-testid="integration-workspace"]'),
      id: await attrOf(page, '[data-testid="integration-workspace"]', 'data-workspace-id'),
    },
    workbench: {
      text: await textOf(page, '[data-testid="integration-workbench"]'),
      key: await attrOf(page, '[data-testid="integration-workbench"]', 'data-workbench'),
    },
    project: {
      text: await textOf(page, '[data-testid="integration-project"]'),
      id: await attrOf(page, '[data-testid="integration-project"]', 'data-project-id'),
    },
    asset: {
      text: await textOf(page, '[data-testid="integration-asset"]'),
      id: await attrOf(page, '[data-testid="integration-asset"]', 'data-asset-id'),
    },
    versions: {
      v1: {
        text: await textOf(page, '[data-testid="integration-version-v1"]'),
        versionId: await attrOf(page, '[data-testid="integration-version-v1"]', 'data-version-id'),
      },
      v2: {
        text: await textOf(page, '[data-testid="integration-version-v2"]'),
        versionId: await attrOf(page, '[data-testid="integration-version-v2"]', 'data-version-id'),
      },
    },
  }
}

export function verifySnapshot(snapshot: Snapshot, input: SnapshotExpectation): void {
  if (!snapshot.identity.text.includes(input.email)) {
    throw new IntegrationError('BROWSER_IDENTITY_MISMATCH', '页面显示身份与登录身份不一致')
  }
  if (snapshot.workspace.id !== input.workspaceId || snapshot.project.id !== input.projectId) {
    throw new IntegrationError('BROWSER_SCOPE_MISMATCH', '页面显示工作空间或项目与请求不一致')
  }
  if (snapshot.workbench.key !== input.workbench) {
    throw new IntegrationError('BROWSER_SCOPE_MISMATCH', '页面显示工作台与请求不一致')
  }
  if (snapshot.asset.id.length === 0 || snapshot.versions.v1.versionId === snapshot.versions.v2.versionId) {
    throw new IntegrationError('BROWSER_ASSET_INVALID', '同名异版样片未展示两个不同版本')
  }
  if (snapshot.versions.v1.text === snapshot.versions.v2.text) {
    throw new IntegrationError('BROWSER_ASSET_INVALID', '同名异版样片版本内容未区分')
  }
}
