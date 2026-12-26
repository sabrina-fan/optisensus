import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Page } from '@playwright/test'
import {
  loginQa,
  openQaProjectEditor,
  reloadQaEditorCheck,
  saveQaEditorRevision,
} from './qa-cy-editor-flow.mts'
import { sha256Hex } from './qa-cy-media-checks.mts'
import { qaCyEvidenceDir } from './qa-cy-web-services.mts'
import { withWindowsBrowser } from './qa-windows-browser.mts'

type WindowsProjectCheck = {
  label: string
  projectId: string
  currentRevision: number
  nextRevision: number
  marker: string
}

export type WindowsCheckInput = {
  webBase: string
  platformUrl: string
  workspaceId: string
  email: string
  password: string
  projects: WindowsProjectCheck[]
  evidencePrefix: string
}

async function editProject(page: Page, input: WindowsCheckInput, project: WindowsProjectCheck) {
  const { label, projectId, currentRevision, nextRevision, marker } = project
  await openQaProjectEditor(page, input, projectId, true)
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute(
    'data-revision',
    String(currentRevision),
    { timeout: 60000 },
  )
  await expect(page.getByTestId('editor-history-count')).toHaveText(`${currentRevision + 1} 个修订`)
  await expect(page.getByTestId('editor-save')).toBeEnabled({ timeout: 60000 })
  const first = page.getByTestId('editor-draft-subtitle-text').first()
  const text = (await first.inputValue()) + marker
  const replacements = await page.getByTestId('editor-replacement-row').count()

  await saveQaEditorRevision(page, { expectedRevision: nextRevision, subtitles: [{ text }] })
  await expect(first).toHaveValue(text)
  const { historyCount } = await reloadQaEditorCheck(page, {
    projectId,
    expectedRevision: nextRevision,
    expectedSubtitle: text,
    expectedReplacements: replacements,
  })
  await expect(first).toHaveValue(text)
  for (const revision of [currentRevision, nextRevision]) {
    const item = page.locator(`[data-testid="editor-history-item"][data-revision="${revision}"]`)
    await expect(item).toHaveAttribute('data-active', String(revision === nextRevision))
  }

  return {
    label,
    before: { revision: currentRevision, history: currentRevision + 1, replacements },
    after: { revision: nextRevision, history: historyCount, replacements },
    ok: true,
  }
}

export async function runQaWindowsCrossMachine(input: WindowsCheckInput): Promise<Record<string, unknown>> {
  await mkdir(qaCyEvidenceDir, { recursive: true })
  return withWindowsBrowser(
    'chrome',
    [input.webBase, input.platformUrl],
    async (browser, { setup, step }) => {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 1100 },
        ignoreHTTPSErrors: true,
        serviceWorkers: 'block',
      })
      const blocked: string[] = []
      const checks = []
      const screenshotFiles: Record<string, string> = {}
      try {
        const page = await context.newPage()
        page.setDefaultTimeout(20000)
        await setup(page, blocked)
        step('登录')
        await loginQa(page, input)
        assert.equal(await page.evaluate(() => navigator.platform), 'Win32')
        for (const project of input.projects) {
          const position = checks.length + 1
          step('续编与重载', position)
          const check = await editProject(page, input, project)
          step('截图', position)
          const name = `${input.evidencePrefix}-${check.label}.png`
          assert.ok(/^[\w-]+\.png$/u.test(name))
          const bytes = await page.screenshot({ path: resolve(qaCyEvidenceDir, name) })
          screenshotFiles[check.label] = `${name}:${sha256Hex(bytes)}`
          checks.push(check)
        }
      } finally {
        await context.close()
      }
      step('外联检查')
      assert.equal(blocked.length, 0, 'Windows 浏览器有外联请求')
      return {
        ok: true,
        platform: 'win32',
        browserVersion: browser.version(),
        checks,
        screenshotFiles,
        external: [],
      }
    },
  )
}
