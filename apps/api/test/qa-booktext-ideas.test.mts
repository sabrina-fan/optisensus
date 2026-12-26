import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { startBookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import {
  importStudioBook,
  generateIdeas,
  studioDetailOf,
  snapshotStudio,
  selectIdea,
} from './support/book-studio-http-client.mts'
import { assertError } from './support/book-studio-http-assert.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'

// CY-Studio 23c216bd book_studio.py:459–478. Python UTF-8 json.dumps with default spacing.
const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const page =
  '实操步骤"\\' + '甲'.repeat(19) + ('\n' + '乙'.repeat(26)).repeat(7) + '\n' + '丙'.repeat(25) + '𠀀'

test(
  'CY-010/011 封面和空白页不作证据，240 码点不提交，241 码点逐字送出并绑定草稿',
  { timeout: 120000 },
  async (t) => {
    const harness = await startBookStudioApiHarness()
    t.after(() => harness.stop())
    const { ctx, simulator, submissions } = harness
    const group = await createSyntheticGroup(ctx, 'booktextideas', 'cy')
    const profileKey = 'book-ideas-default'
    seedLProfile(simulator, group.namespace, {
      profileKey,
      modelId: 'synthetic-book-ideas',
      purpose: 'book.ideas',
      parameters: {},
    })
    simulator.publish(group.namespace, profileKey, {})
    const front = [page, '', '']
    const short = page.replace('丙', '')
    assert.equal(Array.from(short).length, 240)
    const empty = await importStudioBook(ctx, group, studioPdf([...front, '', short, '']))
    for (const mode of ['local', 'ai']) {
      assertError(await generateIdeas(ctx, group, empty.id, { mode }), 422, 'BOOK_NO_IDEAS')
    }
    assert.deepEqual(studioDetailOf(await snapshotStudio(ctx, group, empty.id)).ideas, [])
    assert.equal(submissions.length, 0)
    const book = await importStudioBook(ctx, group, studioPdf([...front, page, page, page, short]))
    const basic = studioDetailOf(await generateIdeas(ctx, group, book.id))
    assert.deepEqual(
      basic.ideas.map((idea) => idea.pageRefs),
      [[4], [5], [6]],
    )
    assert.equal(submissions.length, 0)
    const result = studioDetailOf(await generateIdeas(ctx, group, book.id, { mode: 'ai' }))
    assert.equal(submissions.length, 1)
    const [request] = submissions
    assert.ok(request)
    assert.equal(request.purpose, 'book.ideas')
    assert.equal(request.profileKey, profileKey)
    assert.deepEqual(request.parameters, {})
    const evidence = [4, 5, 6].map((n) => '{"page": ' + n + ', "text": ' + JSON.stringify(page) + '}')
    const content = '{"book": "合成图书", "evidence": [' + evidence.join(', ') + '], "references": []}'
    assert.equal(hash(content), 'a389096a40d7ced17b6b5cc8aec2ad7921fdbdc21ecfbe1556685aea05e57d2d')
    const system = request.input.messages[0]!.content
    assert.equal(hash(system), 'f61606290e8b0b0a68c940722f0d2c5b29bfc9ab43b58c12598e84b8d577ce2d')
    assert.deepEqual(request.input, {
      messages: [
        { role: 'system', content: system },
        { role: 'user', content },
      ],
    })
    assert.equal(result.ideas.length, 6)
    assert.deepEqual(result.ideas.slice(3), basic.ideas)
    const chosen = result.ideas[0]!
    await selectIdea(ctx, group, book.id, chosen.id)
    const saved = studioDetailOf(await snapshotStudio(ctx, group, book.id))
    assert.equal(saved.drafts[0]?.script, chosen.script)
    assert.deepEqual(saved.drafts[0]?.pageRefs, [4])
    assert.equal(submissions.length, 1)
  },
)
