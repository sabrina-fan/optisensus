import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, expect, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  startScriptPairingWebServices,
  syntheticVideo,
  type ScriptPairingWebServices,
} from './support/cy-004-script-pairing-web-services.mts'
import { videoCard } from './support/cy-004-script-pairing-flow.mts'

async function prepare(page: Page, s: ScriptPairingWebServices) {
  await page.goto(s.webBase + '/login', { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(s.email)
  await page.getByTestId('login-password').fill(s.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
  await page.goto(
    s.webBase + '/workbench/cy/projects/' + s.projectId + '/script-pairing?workspaceId=' + s.workspaceId,
  )
  await page
    .getByTestId('pairing-video-input')
    .setInputFiles({ name: 'garden.mp4', mimeType: 'video/mp4', buffer: syntheticVideo(37) })
  const card = videoCard(page, 'garden.mp4')
  await expect(card).toHaveAttribute('data-pairing-status', 'missing')
  await card.getByTestId('pairing-manuscript-input').fill('手稿留作复核')
  await card.getByTestId('pairing-save-manuscript').click()
  await expect(card).toHaveAttribute('data-manuscript', 'true')
  await page.getByTestId('pairing-script-input').setInputFiles({
    name: 'garden.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('今天天气很好，今天天气很好。'),
  })
  await expect(card).toHaveAttribute('data-pairing-status', 'auto_matched')
  return card
}

test('CY-004 有配稿保留手稿，明确点击才提取原声时间，重开复用', { timeout: 200000 }, async (t) => {
  const s = await startScriptPairingWebServices()
  t.after(() => s.close())
  const browser = await chromium.launch({ headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } })
  const blocked: string[] = []
  await blockExternal(page, new URL(s.webBase).origin, blocked, [new URL(s.platform.url).origin])
  const profiles = '**/capabilities?purpose=speech.transcribe'
  await page.route(profiles, (route) => route.fulfill({ json: { status: 'ok', profiles: [] } }))
  const card = await prepare(page, s)
  await expect(card.getByTestId('pairing-transcribe-blocked')).toBeVisible()
  await expect(card.getByRole('button', { name: '提取原声时间' })).toBeDisabled()
  await page.unroute(profiles)
  await page.reload()
  const calls = () =>
    s.speechSimulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/speech/transcriptions')
  assert.equal(calls().length, 0)
  const timing = card.getByRole('button', { name: '提取原声时间' })
  await expect(timing).toBeEnabled()
  await expect(card).toContainText('可能产生费用')
  await timing.click()
  await expect(card).toHaveAttribute('data-draft-status', 'generating')
  await card.getByTestId('pairing-refresh-draft').click()
  await expect(card).toHaveAttribute('data-draft-status', 'ready')
  await page.reload()
  await expect(card).toHaveAttribute('data-pairing-status', 'auto_matched')
  await expect(card.getByTestId('pairing-manuscript-preview')).toContainText('手稿留作复核')
  await expect(card.getByTestId('pairing-paired-script')).toContainText('今天天气很好')
  await expect(card.getByTestId('pairing-draft-sentence')).toHaveCount(2)
  await expect(card.getByTestId('pairing-draft-word')).toHaveCount(6)
  await expect(timing).toBeDisabled()
  assert.equal(calls().length, 1)
  assert.deepEqual(blocked, [])
  await card.screenshot({ path: '../../.cache/qa40/cy004-timing.png' })
})
