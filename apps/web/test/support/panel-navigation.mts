import { expect, type Page } from '@playwright/test'

export type IcCanvasTool = '我的素材' | '提示词库' | '交付归档' | '离线草稿'

const panelIds: Record<IcCanvasTool, string> = {
  我的素材: 'personal-assets-panel',
  提示词库: 'prompt-panel',
  交付归档: 'delivery-panel',
  离线草稿: 'draft-panel',
}

type CanvasResult = { status: number; canvasId?: string; body?: unknown }

async function ensureCanvas(page: Page, webBase: string, workspaceId: string): Promise<string> {
  if (!page.url().startsWith(webBase)) {
    await page.goto(`${webBase}/workbench`, { waitUntil: 'domcontentloaded' })
  }
  const result = (await page.evaluate(async (ws) => {
    const base = `/api/ic/canvas/${encodeURIComponent(ws as string)}/canvases`
    const listed = await fetch(base, { headers: { Accept: 'application/json' } })
    if (listed.ok) {
      const body = (await listed.json()) as { canvases?: { id?: unknown }[] }
      const id = body.canvases?.[0]?.id
      if (typeof id === 'string') return { status: listed.status, canvasId: id, body }
    }
    const created = await fetch(base, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '面板测试画布' }),
    })
    const body: unknown = await created.json()
    const id = (body as { canvas?: { id?: unknown } } | null)?.canvas?.id
    return { status: created.status, ...(typeof id === 'string' ? { canvasId: id } : {}), body }
  }, workspaceId)) as CanvasResult
  if (typeof result.canvasId !== 'string') {
    throw new Error(`无法准备 IC 画布: ${result.status} ${JSON.stringify(result.body).slice(0, 200)}`)
  }
  return result.canvasId
}

export async function selectIcCanvasTool(page: Page, tool: IcCanvasTool): Promise<void> {
  const panel = page.getByTestId(panelIds[tool])
  if ((await panel.count()) === 0) {
    const toolButton = page.getByRole('button', { name: tool, exact: true })
    if (!(await toolButton.isVisible())) {
      await page.getByRole('button', { name: '创作工具', exact: true }).click()
    }
    await toolButton.click()
  }
  await expect(panel).toBeVisible()
}

export async function openIcCanvasTool(
  page: Page,
  webBase: string,
  workspaceId: string,
  tool: IcCanvasTool,
  options: { canvasId?: string } = {},
): Promise<string> {
  const canvasId = options.canvasId ?? (await ensureCanvas(page, webBase, workspaceId))
  await page.goto(
    `${webBase}/ic-001/canvas?workspaceId=${encodeURIComponent(workspaceId)}&canvasId=${encodeURIComponent(canvasId)}`,
    { waitUntil: 'networkidle' },
  )
  await expect(page.getByTestId('board')).toBeVisible({ timeout: 20_000 })
  await selectIcCanvasTool(page, tool)
  return canvasId
}

async function openDetailsPanel(
  page: Page,
  url: string,
  sectionTestId: string,
  panelTestId: string,
): Promise<void> {
  await page.goto(url, { waitUntil: 'networkidle' })
  const section = page.getByTestId(sectionTestId)
  await expect(section).toBeVisible()
  if (!(await section.evaluate((element) => element.hasAttribute('open')))) {
    await section.locator(':scope > summary').click()
  }
  await expect(page.getByTestId(panelTestId)).toBeVisible()
}

export async function openCyDraftPanel(
  page: Page,
  webBase: string,
  workspaceId: string,
  projectId: string,
): Promise<void> {
  await openDetailsPanel(
    page,
    `${webBase}/workbench/cy/projects/${encodeURIComponent(projectId)}/editor?workspaceId=${encodeURIComponent(workspaceId)}`,
    'editor-drafts-section',
    'draft-panel',
  )
}

export async function openCyDeliveryPanel(
  page: Page,
  webBase: string,
  workspaceId: string,
  projectId: string,
): Promise<void> {
  await openDetailsPanel(
    page,
    `${webBase}/workbench/cy/projects/${encodeURIComponent(projectId)}/editor?workspaceId=${encodeURIComponent(workspaceId)}`,
    'editor-delivery-section',
    'delivery-panel',
  )
}

export async function openJmDeliveryPanel(
  page: Page,
  webBase: string,
  workspaceId: string,
  projectId: string,
): Promise<void> {
  await openDetailsPanel(
    page,
    `${webBase}/workbench/jm/projects/${encodeURIComponent(projectId)}/narration?workspaceId=${encodeURIComponent(workspaceId)}`,
    'narration-delivery-section',
    'delivery-panel',
  )
}

export async function openCyGalleryPanel(
  page: Page,
  webBase: string,
  workspaceId: string,
  projectId: string,
): Promise<void> {
  await openDetailsPanel(
    page,
    `${webBase}/workbench/cy/projects/${encodeURIComponent(projectId)}/reference-proposals?workspaceId=${encodeURIComponent(workspaceId)}`,
    'style-gallery-section',
    'gallery-panel',
  )
}
