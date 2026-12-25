import assert from 'node:assert/strict'
import type { FlowContext } from './identity-http-fixtures.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
  permissionChangedPassword,
} from './permissions-http-flow.mts'
import {
  lockStudioDraft,
  requestStudio,
  uploadStudioAudio,
  type StudioBookDetail,
  type StudioDraftView,
} from './book-studio-http-client.mts'
import { syntheticSpeechWav } from './book-studio-fixture.mts'

export async function runAccessCases(
  ctx: FlowContext,
  group: SyntheticGroup,
  other: SyntheticGroup,
  book: StudioBookDetail,
  draft: StudioDraftView,
): Promise<void> {
  const bookPath = `/v1/workbench/workspaces/${group.workspaceId}/workbenches/cy/books/${book.id}`
  const anonymous = await ctx.client.request(bookPath)
  assert.equal(anonymous.status, 401)
  const noCookieWrite = await ctx.client.request(`${bookPath}/ideas`, {
    method: 'POST',
    body: { mode: 'local' },
  })
  assert.equal(noCookieWrite.status, 401)
  const email = 'cy011-viewer@example.test'
  const viewer = await createActiveAccount(ctx, email, 'CY-011 只读成员')
  const invitationId = await inviteMember(ctx, group.account.cookie, group.workspaceId, email, 'viewer')
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  const viewerOpen = await ctx.client.request(bookPath, { cookie: viewer.cookie })
  assert.equal(viewerOpen.status, 200)
  const viewerWrite = await requestStudio(ctx, group, book.id, {
    method: 'PATCH',
    suffix: `/drafts/${draft.id}`,
    body: { revision: 0, script: '只读成员不应能够修改这段合成文案。' },
    cookie: viewer.cookie,
  })
  assert.equal(viewerWrite.status, 403)
  assert.equal((viewerWrite.body as { code: string }).code, 'ROLE_FORBIDDEN')
  const viewerUpload = await uploadStudioAudio(ctx, group, book.id, draft.id, {
    revision: 0,
    bytes: syntheticSpeechWav(),
    cookie: viewer.cookie,
  })
  assert.equal(viewerUpload.status, 403)
  const cross = await ctx.client.request(
    `/v1/workbench/workspaces/${other.workspaceId}/workbenches/cy/books/${book.id}`,
    { cookie: other.account.cookie },
  )
  assert.equal(cross.status, 404)
  assert.equal((cross.body as { code: string }).code, 'BOOK_NOT_FOUND')
  const crossLock = await lockStudioDraft(ctx, other, book.id, draft.id)
  assert.equal(crossLock.status, 404)
  assert.equal(permissionChangedPassword.length > 0, true)
}
