import { returnToOverviewAfterLogin, submitLoginForm } from './permissions-web-browser.mts'
import { expect, type Page } from '@playwright/test'
import { assistantScreenshot, type AssistantWebServices } from './ic-010-assistant-services.mts'

type JsonRecord = Record<string, unknown>

type McpReply = { status: number; body: JsonRecord }

export async function loginAssistantOwner(
  page: Page,
  services: AssistantWebServices,
  email = services.email,
): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await submitLoginForm(page, email, services.password)
  if (email === services.memberEmail) await returnToOverviewAfterLogin(page)
  await expect(page).toHaveURL(/\/workbench$/u)
}

export async function openAssistantLab(page: Page, services: AssistantWebServices): Promise<void> {
  await page.goto(
    `${services.webBase}/ic-010/assistant-lab?workspaceId=${encodeURIComponent(services.workspaceId)}`,
    { waitUntil: 'networkidle' },
  )
  const lab = page.getByTestId('assistant-lab')
  await expect(lab).toBeVisible()
  await expect(lab).toHaveAttribute('data-workspace-id', services.workspaceId)
  await expect(page.getByTestId('canvas-loading')).toHaveCount(0, { timeout: 15000 })
}

export async function createCanvasInAssistantLab(page: Page, services: AssistantWebServices): Promise<void> {
  await expect(page.getByTestId('assistant-lab')).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('canvas-empty')).toBeVisible()
  await page.getByTestId('canvas-create').click()
  await expect(page.getByTestId('canvas-summary')).toHaveAttribute('data-nodes', '2', { timeout: 15000 })
  await expect(page.getByTestId('canvas-summary')).toHaveAttribute('data-edges', '1')
  await expect(page.getByTestId('canvas-summary')).toHaveAttribute('data-version', '1')
  await expect(page.getByTestId('canvas-version')).toHaveText('v1')
  await expect(page.getByTestId('canvas-node-text-1')).toContainText('合成笔记')
  await expect(page.getByTestId('canvas-node-text-2')).toContainText('第二段')
  await expect(page.getByTestId('canvas-edge-edge-1')).toContainText('text-1:out → text-2:in')
  await expect(page.getByTestId('model-profile-select')).toBeVisible({ timeout: 15000 })
  await assistantScreenshot(page, '00-canvas-created.png')
  expect(services.workspaceId).not.toBe('')
}

async function mcpCanvasCall(
  services: AssistantWebServices,
  token: string,
  method: string,
  params?: JsonRecord,
  id: string | number = 'mcp-1',
): Promise<McpReply> {
  const response = await fetch(`${services.apiBase}/v1/mcp/canvas`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id,
      method,
      ...(params === undefined ? {} : { params }),
    }),
  })
  const body = (await response.json().catch(() => ({}))) as JsonRecord
  return { status: response.status, body }
}

function toolNamesOf(reply: McpReply): string[] {
  const result = reply.body.result as { tools?: Array<{ name: string }> } | undefined
  return (result?.tools ?? []).map((tool) => tool.name).sort()
}

function toolStructured(reply: McpReply): JsonRecord {
  const result = reply.body.result as { structuredContent?: JsonRecord } | undefined
  return result?.structuredContent ?? {}
}

async function verifyMcpBeforeRevoke(services: AssistantWebServices, token: string): Promise<void> {
  const listed = await mcpCanvasCall(services, token, 'tools/list')
  expect(listed.status).toBe(200)
  expect(toolNamesOf(listed)).toEqual(['get_canvas_summary', 'update_node', 'update_text_node'].sort())
  const summary = await mcpCanvasCall(services, token, 'tools/call', {
    name: 'get_canvas_summary',
    arguments: {},
  })
  expect(summary.status).toBe(200)
  const structured = toolStructured(summary)
  expect(structured.nodeCount).toBe(2)
  expect(structured.edgeCount).toBe(1)
  expect((structured.nodes as Array<{ id: string }>).map((node) => node.id).sort()).toEqual([
    'text-1',
    'text-2',
  ])
  const denied = await mcpCanvasCall(services, token, 'tools/call', {
    name: 'delete_node',
    arguments: { nodeId: 'text-1' },
  })
  expect(denied.status).toBe(200)
  const deniedResult = denied.body.result as { isError?: boolean; structuredContent?: JsonRecord }
  expect(deniedResult.isError).toBe(true)
  expect(deniedResult.structuredContent?.code).toBe('ASSISTANT_TOOL_UNAUTHORIZED')
}

export async function createGrantInAssistantLab(
  page: Page,
  services: AssistantWebServices,
): Promise<{ token: string; grantId: string }> {
  await page.getByTestId('grant-tool-update_text_node').check()
  await page.getByTestId('grant-tool-update_node').check()
  await page.getByTestId('grant-create').click()
  const tokenBox = page.getByTestId('grant-token')
  await expect(tokenBox).toBeVisible({ timeout: 15000 })
  const token = (await page.getByTestId('grant-token-value').innerText()).trim()
  const grantId = (await tokenBox.getAttribute('data-grant-id')) ?? ''
  expect(token).toMatch(/^mcp_[A-Za-z0-9_-]{20,}$/u)
  expect(grantId).toMatch(/^cag_[A-Za-z0-9-]+$/u)
  const row = page.getByTestId(`grant-row-${grantId}`)
  await expect(row).toHaveAttribute('data-status', 'active', { timeout: 15000 })
  await expect(row).toContainText('update_text_node')
  await expect(row).toContainText('update_node')
  await expect(row).toContainText('text-1')
  await expect(page.getByTestId('grant-select').locator(`option[value="${grantId}"]`)).toHaveCount(1)
  await verifyMcpBeforeRevoke(services, token)
  await expect(page.getByTestId('canvas-version')).toHaveText('v1')
  await assistantScreenshot(page, '01-grant-created.png')
  return { token, grantId }
}

async function applyAndUndoChange(page: Page): Promise<string> {
  await expect(page.getByTestId('run-reply')).toHaveText('已完成画布工具调用', { timeout: 30000 })
  await expect(page.getByTestId('run-invocation')).toContainText('assistant-canvas')
  await expect(page.getByTestId('tool-result-0')).toHaveAttribute('data-tool', 'update_text_node')
  const changeId = (await page.getByTestId('run-change').getAttribute('data-change-id')) ?? ''
  expect(changeId).toMatch(/^chg_[A-Za-z0-9-]+$/u)
  await expect(page.getByTestId('canvas-version')).toHaveText('v1')
  await expect(page.getByTestId(`change-row-${changeId}`)).toHaveAttribute('data-status', 'pending', {
    timeout: 15000,
  })
  await expect(page.getByTestId('change-detail')).toHaveAttribute('data-change-id', changeId)
  await expect(page.getByTestId('change-detail')).toHaveAttribute('data-status', 'pending')
  await expect(page.getByTestId('change-after')).toContainText('助手更新标题')
  await expect(page.getByTestId('change-after')).toContainText('助手更新正文')
  await expect(page.getByTestId('canvas-node-text-1')).toContainText('合成笔记')
  await assistantScreenshot(page, '02-pending-change.png')
  await page.getByTestId('change-confirm').click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v2', { timeout: 15000 })
  await expect(page.getByTestId('change-detail')).toHaveAttribute('data-status', 'applied', {
    timeout: 15000,
  })
  await expect(page.getByTestId('canvas-node-text-1')).toContainText('助手更新标题')
  await expect(page.getByTestId('canvas-node-text-1')).toContainText('助手更新正文')
  await assistantScreenshot(page, '03-confirmed.png')
  await page.getByTestId('change-undo').click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v3', { timeout: 15000 })
  await expect(page.getByTestId('change-detail')).toHaveAttribute('data-status', 'undone', {
    timeout: 15000,
  })
  await expect(page.getByTestId('canvas-node-text-1')).toContainText('合成笔记')
  await expect(page.getByTestId('canvas-node-text-1')).toContainText('合成正文')
  return changeId
}

export async function runAssistantUpdateAndUndo(page: Page, grantId: string): Promise<{ changeId: string }> {
  await page.getByTestId('model-profile-select').selectOption('assistant-canvas')
  await expect(page.getByTestId('model-capability-meta')).toContainText('vendor-l-canvas-update-v1')
  await page.getByTestId('grant-select').selectOption(grantId)
  await page.getByTestId('turn-scope').selectOption('edit')
  await page.getByTestId('assistant-message').fill('请更新 text-1 的标题与正文')
  await page.getByTestId('assistant-run').click()
  const changeId = await applyAndUndoChange(page)
  await page.getByTestId('audit-refresh').click()
  for (const action of ['grant.create', 'assistant.run', 'tool.call', 'change.confirm', 'change.undo']) {
    await expect(
      page.locator(`[data-testid^="audit-row-"][data-action="${action}"][data-outcome="ok"]`).first(),
    ).toBeVisible({ timeout: 15000 })
  }
  await assistantScreenshot(page, '04-undone-audit.png')
  return { changeId }
}

async function verifyRevokedCalls(
  services: AssistantWebServices,
  token: string,
  grantId: string,
): Promise<void> {
  const mcp = await mcpCanvasCall(services, token, 'tools/list')
  expect(mcp.status).toBe(403)
  const error = mcp.body.error as { data?: { code?: string } } | undefined
  expect(error?.data?.code).toBe('ASSISTANT_MCP_GRANT_REVOKED')
  const requestsBefore = services.simulator.requests.length
  const response = await fetch(
    `${services.apiBase}/v1/workbench/workspaces/${services.workspaceId}/workbenches/ic/canvases/${encodeURIComponent(
      await canvasIdOfPageOrApi(services),
    )}/assistant/run`,
    {
      method: 'POST',
      headers: { Cookie: services.ownerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grantId,
        purpose: 'text.generate',
        profileKey: 'assistant-canvas',
        parameters: { prompt: '撤权后调用' },
        messages: [{ role: 'user', content: '撤权后调用' }],
      }),
    },
  )
  const body = (await response.json().catch(() => ({}))) as JsonRecord
  expect(response.status).toBe(403)
  expect(body.code).toBe('ASSISTANT_GRANT_REVOKED')
  expect(services.simulator.requests.length).toBe(requestsBefore)
}

async function canvasIdOfPageOrApi(services: AssistantWebServices): Promise<string> {
  const listed = await fetch(
    `${services.apiBase}/v1/workbench/workspaces/${services.workspaceId}/workbenches/ic/canvases`,
    { headers: { Cookie: services.ownerCookie } },
  )
  const body = (await listed.json()) as { canvases?: Array<{ id: string }> }
  const id = body.canvases?.[0]?.id
  expect(id).toBeTruthy()
  return id ?? ''
}

export async function verifyForbiddenAndRevoke(
  page: Page,
  services: AssistantWebServices,
  grant: { token: string; grantId: string },
): Promise<void> {
  const before = await page.locator('[data-testid^="change-row-"]').count()
  await page.getByTestId('model-profile-select').selectOption('assistant-forbidden')
  await expect(page.getByTestId('model-capability-meta')).toContainText('vendor-l-canvas-update-forbidden-v1')
  await page.getByTestId('turn-scope').selectOption('edit')
  await page.getByTestId('assistant-message').fill('请更新节点标题')
  await page.getByTestId('assistant-run').click()
  const error = page.getByTestId('run-error')
  await expect(error).toBeVisible({ timeout: 30000 })
  await expect(error).toHaveAttribute('data-code', 'ASSISTANT_TARGET_FORBIDDEN')
  await expect(error).toContainText('目标节点不在授权范围')
  await expect(page.getByTestId('canvas-version')).toHaveText('v3')
  await expect(page.locator('[data-testid^="change-row-"]')).toHaveCount(before)
  await page.getByTestId('audit-refresh').click()
  await expect(
    page
      .locator(
        '[data-testid^="audit-row-"][data-action="tool.call"][data-outcome="denied"][data-tool="update_node"]',
      )
      .first(),
  ).toBeVisible({ timeout: 15000 })
  await assistantScreenshot(page, '05-forbidden-target.png')

  await page.getByTestId(`grant-revoke-${grant.grantId}`).click()
  await expect(page.getByTestId(`grant-row-${grant.grantId}`)).toHaveAttribute('data-status', 'revoked', {
    timeout: 15000,
  })
  await expect(page.getByTestId('grant-token')).toHaveCount(0)
  await verifyRevokedCalls(services, grant.token, grant.grantId)
  await page.getByTestId('audit-refresh').click()
  await expect(
    page.locator('[data-testid^="audit-row-"][data-action="grant.revoke"][data-outcome="ok"]').first(),
  ).toBeVisible({ timeout: 15000 })
  await expect(
    page.locator('[data-testid^="audit-row-"][data-action="mcp.auth"][data-outcome="denied"]').first(),
  ).toBeVisible({ timeout: 15000 })
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('assistant-lab')).toBeVisible()
  await expect(page.getByTestId('canvas-loading')).toHaveCount(0, { timeout: 15000 })
  await expect(page.getByTestId('grant-token')).toHaveCount(0)
  await expect(page.getByTestId(`grant-row-${grant.grantId}`)).toHaveAttribute('data-status', 'revoked')
  expect(await page.content()).not.toContain(grant.token)
  await assistantScreenshot(page, '06-revoked.png')
}

export async function verifyViewerIsolation(page: Page, services: AssistantWebServices): Promise<void> {
  await loginAssistantOwner(page, services, services.memberEmail)
  await openAssistantLab(page, services)
  const lab = page.getByTestId('assistant-lab')
  await expect(lab).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('workspace-role')).toContainText('只读')
  await expect(page.getByTestId('canvas-summary')).toHaveAttribute('data-version', '3')
  await expect(page.getByTestId('canvas-create')).toBeDisabled()
  await expect(page.getByTestId('grant-create')).toBeDisabled()
  await expect(page.getByTestId('assistant-run')).toBeDisabled()
  await expect(page.getByTestId('grant-empty')).toBeVisible()
  await expect(page.getByTestId('change-empty')).toBeVisible()
  await expect(page.getByTestId('audit-empty')).toBeVisible()
  await assistantScreenshot(page, '07-viewer-readonly.png')
}
