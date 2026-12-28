import { test, expect, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  login,
  openWorkflowPage,
  startSampleRun,
  completeExecution,
  refreshRun,
  expectRunStatus,
  expectStepStatus,
  decideStep,
  expectReadonly,
} from './support/sh-005-workflow-web-flow.mts'
import { startWorkflowWebServices } from './support/sh-005-workflow-web-services.mts'
import { acceptInvitation, createSessionAccount } from './support/permissions-web-api.mts'
import { projectApiPath } from './support/delivery-web-flow.mts'

async function inviteReviewer(page: Page, s: Awaited<ReturnType<typeof startWorkflowWebServices>>) {
  const member = await createSessionAccount(s.apiBase, 'reviewer@example.test', '合成审批成员')
  const ws = s.apiBase + '/v1/workspaces/' + s.workspaceId
  const invitation = await page.request.post(ws + '/invitations', {
    data: { email: member.email, role: 'member' },
  })
  expect(invitation.status()).toBe(201)
  await acceptInvitation(
    s.apiBase,
    member.cookie,
    ((await invitation.json()) as { invitation: { id: string } }).invitation.id,
  )
  return { member, ws }
}

async function expectReadonlyApproval(reviewer: Page, runId: string) {
  await expectReadonly(reviewer)
  await expect(reviewer.getByTestId('workflow-run')).toHaveAttribute('data-run-id', runId)
  await expectRunStatus(reviewer, 'waiting_confirmation')
  await expect(reviewer.getByTestId('workflow-approve-approval-gate')).toBeDisabled()
  await expectStepStatus(reviewer, 'sample-render', 'pending', 0)
}

test('CY 预览关页后完成，原审批页降权不得放行，IC/JM 不能推进同一运行', async ({ page, browser }) => {
  const s = await startWorkflowWebServices()
  const blocked: string[] = []
  const ctx = await browser.newContext()
  try {
    await blockExternal(page, s.webBase, blocked)
    await login(page, s)
    const { member, ws } = await inviteReviewer(page, s)
    const producer = await page.context().newPage()
    await openWorkflowPage(producer, s, 'cy')
    const run = await startSampleRun(producer)
    await expectStepStatus(producer, 'draft-preview', 'running', 1)
    await producer.close()
    await completeExecution(s, 'cy', run, 'draft-preview')
    await openWorkflowPage(page, s, 'cy')
    await refreshRun(page, run)
    await expectRunStatus(page, 'waiting_confirmation')
    const reviewer = await ctx.newPage()
    await blockExternal(reviewer, s.webBase, blocked)
    await login(reviewer, s, member.email)
    await openWorkflowPage(reviewer, s, 'cy')
    const approve = reviewer.getByTestId('workflow-approve-approval-gate')
    await expect(approve).toBeEnabled()
    await reviewer.getByTestId('workflow-run').screenshot({ path: test.info().outputPath('gate.png') })
    for (const b of ['ic', 'jm'] as const) {
      const path = s.apiBase + projectApiPath(s.workspaceId, b, s.projects[b]) + '/workflows/runs/' + run
      const cross = await page.request.post(path + '/advance')
      expect([403, 404]).toContain(cross.status())
      expect(await cross.text()).not.toContain('draft-preview')
    }
    const downgrade = await page.request.patch(ws + '/members/' + member.userId, { data: { role: 'viewer' } })
    expect(downgrade.status()).toBe(200)
    const denied = reviewer.waitForResponse((r) => r.url().endsWith('/steps/approval-gate/decision'))
    await approve.click()
    expect((await denied).status()).toBe(403)
    await expectReadonlyApproval(reviewer, run)
    await reviewer.reload()
    await expectReadonlyApproval(reviewer, run)
    await reviewer
      .getByTestId('workflows-page')
      .screenshot({ path: test.info().outputPath('downgraded.png') })
    await page.reload()
    await expectRunStatus(page, 'waiting_confirmation')
    await decideStep(page, run, 'approval-gate', 'approve')
    await expectStepStatus(page, 'sample-render', 'running', 1)
    await completeExecution(s, 'cy', run, 'sample-render')
    await refreshRun(page, run)
    await expectRunStatus(page, 'succeeded')
    expect(blocked).toEqual([])
  } finally {
    await ctx.close()
    await s.close()
  }
})
