import assert from 'node:assert/strict'
import { test } from 'node:test'

const { BookStudioRuntime } = (await import(
  new URL('../dist/book-studio-runtime.js', import.meta.url).href
)) as typeof import('../src/book-studio-runtime.ts')
const { BookError } = (await import(
  new URL('../dist/books/errors.js', import.meta.url).href
)) as typeof import('../src/books/errors.ts')

const original = { id: 'draft-a', locked: { frames: 90, pages: [4, 1] }, title: '旧稿' }
const persisted = { title: '旧稿', id: 'draft-a', locked: { pages: [4, 1], frames: 90 } }
const peer = { id: 'draft-b', title: '初稿' }
const changed = { ...original, title: '新稿' }
const peerChanged = { ...peer, title: '另一个任务的成片' }

type Save = InstanceType<typeof BookStudioRuntime>['save']
type Draft = (typeof original | typeof peer) & { locked?: { frames: number; pages: number[] } }
function saveWithConflict(drafts: Draft[], next: Draft[], fresh: Draft[]) {
  const runtime = new BookStudioRuntime({} as ConstructorParameters<typeof BookStudioRuntime>[0])
  const scope = { workspaceId: 'w', ownerNamespace: 'ns', userId: 'u', workbench: 'cy' }
  const loaded = { detail: { book: { id: 'book' } }, version: 1, state: { drafts } }
  const saved: unknown[] = []
  const store = {
    saveStudio(_scope: unknown, _book: string, version: number, state: unknown) {
      if (version === 1) throw new BookError('BOOK_DRAFT_REVISION_CONFLICT', '另一个批次已更新')
      assert.equal(version, 2)
      saved.push(state)
      return 3
    },
    studio: () => ({ version: 2, state: { drafts: fresh, activeDraft: 'draft-b' } }),
  }
  const args = [store, scope, loaded, { drafts: next }, new Date(0)] as unknown as Parameters<Save>
  return { result: runtime.save(...args), saved }
}

test('CY-015 多稿并行按持久化内容合并，JSON 对象键顺序不构成修改', async () => {
  const { result, saved } = saveWithConflict([original, peer], [changed, peer], [peerChanged, persisted])
  const merged = await result
  assert.equal(merged.version, 3)
  assert.equal(merged.state.activeDraft, peer.id)
  assert.deepEqual(merged.state.drafts, [peerChanged, changed])
  assert.deepEqual(saved, [merged.state])
})

test('CY-015 同稿同时换页、删除、同名新增均不得被延迟保存覆盖', async () => {
  const otherOrder = { ...original, locked: { frames: 90, pages: [1, 4] } }
  for (const [before, fresh] of [
    [[original], [otherOrder]],
    [[original], []],
    [[], [original]],
  ] as const) {
    const { result, saved } = saveWithConflict([...before], [changed], [...fresh])
    await assert.rejects(result, { code: 'BOOK_DRAFT_REVISION_CONFLICT' })
    assert.deepEqual(saved, [])
  }
})
