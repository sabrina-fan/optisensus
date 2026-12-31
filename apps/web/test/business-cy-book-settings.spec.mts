import { expect, test } from '@playwright/test'
import { runBusinessCall } from '../lib/business-api/contract.ts'
import { bookStudio } from '../lib/business-api/cy.ts'

const native = globalThis.fetch

function payload(init?: RequestInit): unknown {
  if (typeof init?.body !== 'string') throw new Error('图书设置必须使用 JSON 请求')
  return JSON.parse(init.body)
}
const base = bookStudio.bookStudioBasePath('workspace 2')
const original = { id: 'ab12000000000002', version: 3 }
const changes = {
  title: '合成新书名',
  coverPage: 5,
  dailyEnabled: false,
  dailyTime: '09:08',
  keywords: ['第二版', '试读'],
}
const saved = {
  ...original,
  ...changes,
  version: 4,
  pageCount: 6,
  pages: [],
  ideas: [],
  drafts: [],
  dailyAnchor: '2026-12-30T09:50:23.000Z',
  timezone: 'Asia/Shanghai',
  nextRunAt: null,
}

test.afterEach(() => {
  globalThis.fetch = native
})

test('CY-010 从读到的书籍版本一次更新五项设置，保留关闭值和原书快照', async () => {
  const writes: unknown[] = []
  globalThis.fetch = async (path, init) => {
    writes.push([path, init?.method, init?.credentials, init?.cache, payload(init)])
    return Response.json({ status: 'ok', book: saved })
  }
  const result = await bookStudio.configureStudioBook(base, original, changes)
  expect(writes).toEqual([
    [
      '/api/workbench/workspaces/workspace%202/workbenches/cy/books/ab12000000000002',
      'PATCH',
      'same-origin',
      'no-store',
      { expectedVersion: 3, ...changes },
    ],
  ])
  expect(result).toEqual(saved)
  expect(result.dailyEnabled).toBe(false)
  expect(result.nextRunAt).toBeNull()
  expect(original).toEqual({ id: 'ab12000000000002', version: 3 })
})

test('CY-010 只改封面时不回写其余值，版本过期、撤权和断回执都不重发', async () => {
  const writes: unknown[] = []
  const send = () => runBusinessCall(() => bookStudio.configureStudioBook(base, original, { coverPage: 5 }))
  globalThis.fetch = async (_, init) => {
    writes.push(payload(init))
    if (writes.length === 1) return Response.json({ code: 'BOOK_VERSION_CONFLICT' }, { status: 412 })
    if (writes.length === 2) return Response.json({ code: 'FORBIDDEN' }, { status: 403 })
    throw new TypeError('Failed to fetch')
  }
  expect(await send()).toMatchObject({
    ok: false,
    error: { kind: 'version-conflict', status: 412, code: 'BOOK_VERSION_CONFLICT' },
  })
  expect(await send()).toMatchObject({
    ok: false,
    error: { kind: 'rejected', status: 403, code: 'FORBIDDEN' },
  })
  expect(await send()).toMatchObject({ ok: false, error: { kind: 'uncertain', checkOriginal: true } })
  expect(writes).toEqual(Array.from({ length: 3 }, () => ({ expectedVersion: 3, coverPage: 5 })))
})

test('CY-010 空修改、越权字段、非正安全版本和无效书籍地址不引发写入', async () => {
  let writes = 0
  globalThis.fetch = async () => {
    writes++
    return Response.json({ status: 'ok', book: saved })
  }
  const malformed = [
    {},
    { title: undefined },
    { title: '    ' },
    { dailyTime: '24:00' },
    { dailyEnabled: 1 },
    { coverPage: 0 },
    { keywords: [' '] },
    { keywords: Array(9).fill('单词') },
    { title: '新稿', actorId: 'fake' },
    { title: '新稿', expectedVersion: 4 },
    { researchSource: 'external' },
  ]
  for (const patch of malformed) {
    await expect(
      bookStudio.configureStudioBook(base, original, patch as bookStudio.StudioBookSettings),
    ).rejects.toMatchObject({ code: 'INVALID_BOOK_INPUT' })
  }
  for (const version of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    await expect(
      bookStudio.configureStudioBook(base, { ...original, version }, changes),
    ).rejects.toMatchObject({ code: 'INVALID_BOOK_INPUT' })
  }
  for (const id of ['', '.', '..']) {
    await expect(bookStudio.configureStudioBook(base, { ...original, id }, changes)).rejects.toMatchObject({
      code: 'INVALID_BOOK_INPUT',
    })
  }
  expect(writes).toBe(0)
})

test('CY-010 旧版本、越版、错书、错值及异常设置回执不能当成功', async () => {
  const replies = [
    { ...saved, version: 3 },
    { ...saved, version: 5 },
    { ...saved, id: 'ab12000000000003' },
    { ...saved, title: '合成原书名' },
    { ...saved, dailyEnabled: true },
    { ...saved, dailyTime: '00:00' },
    { ...saved, keywords: ['旧词'] },
    { ...saved, coverPage: 1 },
    { ...saved, coverPage: 5, pageCount: 3 },
  ]
  let writes = 0
  for (const book of replies) {
    globalThis.fetch = async () => {
      writes++
      return Response.json({ status: 'ok', book })
    }
    const result = await runBusinessCall(() => bookStudio.configureStudioBook(base, original, changes))
    expect(result).toMatchObject({
      ok: false,
      error: { kind: 'uncertain', code: 'BOOK_STUDIO_RESPONSE_INVALID', checkOriginal: true },
    })
  }
  expect(writes).toBe(replies.length)
})
