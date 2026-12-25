import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { startBookStudioApiHarness, type BookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { importStudioBook, lockStudioDraft, studioDetailOf } from './support/book-studio-http-client.mts'
import { createDraftWithAudio } from './support/book-studio-creation-http-support.mts'
import { assertError } from './support/book-studio-http-assert.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './support/permissions-http-flow.mts'

let harness: BookStudioApiHarness
let ctx: FlowContext
let casRoot: string

before(async () => {
  casRoot = await mkdtemp(join(tmpdir(), 'qa-policy-book-cas-'))
  harness = await startBookStudioApiHarness({
    apiEnv: { OPTISENSUS_CREATION_CAS_ROOT: casRoot },
  })
  ctx = harness.ctx
})

after(async () => {
  await harness?.stop()
  if (casRoot !== undefined) await rm(casRoot, { recursive: true, force: true })
})

function seedTranscriptionProfile(group: SyntheticGroup): void {
  seedLProfile(harness.simulator, group.namespace, {
    profileKey: 'transcription-default',
    modelId: 'synthetic-transcription-v1',
    purpose: 'speech.transcribe',
    capabilities: ['speech.transcribe'],
    parameters: {},
  })
}

function speechPosts(): number {
  return harness.simulator.requests.filter(
    (entry) => entry.method === 'POST' && entry.path === '/v1/speech/transcriptions',
  ).length
}

async function prepare(group: SyntheticGroup): Promise<{ bookId: string; draftId: string }> {
  seedTranscriptionProfile(group)
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id)
  return { bookId: book.id, draftId: draft.id }
}

async function memberOf(group: SyntheticGroup, role: 'member' | 'viewer') {
  const email = `qa-policy-${role}-${Date.now()}@example.test`
  const account = await createActiveAccount(ctx, email, `QA 策略 ${role}`)
  const invitationId = await inviteMember(ctx, group.account.cookie, group.workspaceId, email, role)
  await acceptInvitation(ctx, account.cookie, invitationId)
  return account
}

async function casObjects(): Promise<string[]> {
  const objects = join(casRoot, 'objects')
  let prefixes: string[] = []
  try {
    prefixes = await readdir(objects)
  } catch {
    return []
  }
  const files: string[] = []
  for (const prefix of prefixes) {
    for (const name of await readdir(join(objects, prefix))) files.push(join(objects, prefix, name))
  }
  return files
}

test('模型配置变化失效时间轴缓存，授权撤销拒绝且不绕过缓存，恢复后重新校验', async () => {
  const group = await createSyntheticGroup(ctx, 'policy-model', 'cy')
  const base = speechPosts()
  const { bookId, draftId } = await prepare(group)
  const first = await lockStudioDraft(ctx, group, bookId, draftId)
  assert.equal(first.status, 200, first.text)
  assert.equal(speechPosts(), base + 1)
  const repeated = await lockStudioDraft(ctx, group, bookId, draftId)
  assert.equal(repeated.status, 200, repeated.text)
  assert.equal(speechPosts(), base + 1, '同策略同摘要应命中缓存')
  harness.simulator.publish(group.namespace, 'transcription-default', {
    modelId: 'synthetic-transcription-v2',
  })
  const changed = await lockStudioDraft(ctx, group, bookId, draftId)
  assert.equal(changed.status, 200, changed.text)
  assert.equal(speechPosts(), base + 2, '模型配置变化应重新转写')
  harness.simulator.setAuthorization(group.namespace, 'transcription-default', 'revoked', null)
  const revoked = await lockStudioDraft(ctx, group, bookId, draftId)
  assertError(revoked, 502, 'BOOK_SPEECH_FAILED')
  assert.equal(speechPosts(), base + 2, '授权撤销后不得复用旧缓存或再次提交')
  harness.simulator.setAuthorization(group.namespace, 'transcription-default', 'active', null)
  const restored = await lockStudioDraft(ctx, group, bookId, draftId)
  assert.equal(restored.status, 200, restored.text)
  assert.equal(speechPosts(), base + 2, '恢复同策略后应命中对应缓存')
})

test('不同成员时间轴缓存隔离，角色降级后拒绝且不产生新转写', async () => {
  const group = await createSyntheticGroup(ctx, 'policy-member', 'cy')
  const base = speechPosts()
  const { bookId, draftId } = await prepare(group)
  const ownerLock = await lockStudioDraft(ctx, group, bookId, draftId)
  assert.equal(ownerLock.status, 200, ownerLock.text)
  assert.equal(speechPosts(), base + 1)
  const member = await memberOf(group, 'member')
  const memberGroup = { ...group, account: member }
  const memberLock = await lockStudioDraft(ctx, memberGroup, bookId, draftId)
  assert.equal(memberLock.status, 200, memberLock.text)
  assert.equal(speechPosts(), base + 2, '不同成员不应复用彼此的时间轴缓存')
  const downgraded = await ctx.client.request(
    `/v1/workspaces/${group.workspaceId}/members/${member.userId}`,
    { method: 'PATCH', cookie: group.account.cookie, body: { role: 'viewer' } },
  )
  assert.equal(downgraded.status, 200, downgraded.text)
  const denied = await lockStudioDraft(ctx, memberGroup, bookId, draftId)
  assert.equal(denied.status, 403, denied.text)
  assert.equal(speechPosts(), base + 2, '降级后不得触碰缓存或重新转写')
})

test('损坏时间轴缓存回源重建，且不清理缓存根目录正式文件', async () => {
  const group = await createSyntheticGroup(ctx, 'policy-corrupt', 'cy')
  const base = speechPosts()
  const { bookId, draftId } = await prepare(group)
  const before = await casObjects()
  const first = await lockStudioDraft(ctx, group, bookId, draftId)
  assert.equal(first.status, 200, first.text)
  assert.equal(speechPosts(), base + 1)
  const created = (await casObjects()).filter((file) => !before.includes(file))
  assert.equal(created.length, 1)
  const formal = join(casRoot, 'formal-keep.txt')
  await writeFile(formal, 'formal-object')
  await writeFile(created[0]!, '{broken')
  const rebuilt = await lockStudioDraft(ctx, group, bookId, draftId)
  assert.equal(rebuilt.status, 200, rebuilt.text)
  assert.equal(speechPosts(), base + 2)
  const body = await readFile(created[0]!, 'utf8')
  assert.match(body, /^\{"schemaVersion"/u)
  assert.match(body, /"sentences"/u)
  assert.equal(await readFile(formal, 'utf8'), 'formal-object')
  const detail = studioDetailOf(rebuilt)
  assert.equal(detail.drafts[0]?.locked?.frames, 252)
})
