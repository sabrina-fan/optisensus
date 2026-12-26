import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { StudioBookDetail, StudioBookSummary } from '../lib/book-studio-client.ts'
import {
  createShelfIntent,
  loadInitialShelf,
  type ShelfIntent,
} from '../app/workbench/[workbench]/projects/[projectId]/books/book-shelf-hydration.ts'
import {
  mergeBookSummary,
  shelfBookLabel,
} from '../app/workbench/[workbench]/projects/[projectId]/books/book-studio-format.ts'

const OLDER = 'aaaaaaaaaaaaaaaa'
const NEWER = 'bbbbbbbbbbbbbbbb'

function summary(id: string, created: string, coverPage = 1, pageCount = 6): StudioBookSummary {
  return {
    id,
    title: '同名书',
    author: '著者',
    version: 1,
    pageCount,
    coverPage,
    created,
  }
}

function detail(id: string, created: string, coverPage: number): StudioBookDetail {
  return {
    id,
    title: '同名书',
    author: '著者',
    version: 1,
    pageCount: 6,
    created,
    updated: created,
    originalName: '同名书.pdf',
    keywords: [],
    pages: [],
    ideas: [],
    drafts: [],
    activeDraft: null,
    coverPage,
  }
}

function shelfHarness(list: () => Promise<StudioBookSummary[]>, gateOpen = false) {
  let books: StudioBookSummary[] = []
  let selected: string | null = null
  let applied: string | null = null
  const opens: string[] = []
  const intent = createShelfIntent()
  let releaseOpen: (value: StudioBookDetail) => void = () => {
    throw new Error('打开书页的闸门尚未装上')
  }
  const openGate = new Promise<StudioBookDetail>((resolve) => {
    releaseOpen = resolve
  })
  const pending = loadInitialShelf({
    active: () => true,
    intent,
    books: () => books,
    selectedId: () => selected,
    replaceBooks: (next) => {
      books = next
    },
    applyBook: (book) => {
      applied = book.id
      selected = book.id
      books = mergeBookSummary(books, book)
    },
    list,
    open: (bookId) => {
      opens.push(bookId)
      if (!gateOpen) return Promise.resolve(detail(bookId, '2026-12-26T08:00:00+08:00', 1))
      return openGate
    },
  })
  return {
    intent,
    opens,
    pending,
    releaseOpen,
    place(book: StudioBookDetail) {
      books = mergeBookSummary(books, book)
      selected = book.id
    },
    read: () => ({ books, selected, applied }),
  }
}

function pendingShelf() {
  let releaseList!: (books: StudioBookSummary[]) => void
  const listGate = new Promise<StudioBookSummary[]>((resolve) => {
    releaseList = resolve
  })
  return { shelf: shelfHarness(() => listGate), releaseList }
}

async function untilOpen(opens: readonly string[]): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (opens.length > 0) return
    await new Promise((resolve) => {
      setImmediate(resolve)
    })
  }
  assert.fail('初始打开没有发出')
}

test('列表返回前导入的同名书会留在书架上，晚到的自动打开不会改回旧书', async () => {
  const { shelf, releaseList } = pendingShelf()
  shelf.place(detail(NEWER, '2026-12-26T11:30:00+08:00', 5))
  shelf.intent.start()
  releaseList([summary(OLDER, '2026-12-26T08:00:00+08:00')])
  await shelf.pending
  const state = shelf.read()
  assert.deepEqual(
    state.books.map((book) => book.id),
    [NEWER, OLDER],
  )
  assert.equal(state.selected, NEWER)
  assert.equal(state.applied, null)
  assert.deepEqual(shelf.opens, [])
  assert.equal(state.books[0]?.coverPage, 5)
})

test('晚到的列表不能把已在书架上的书换回旧封面', async () => {
  const { shelf, releaseList } = pendingShelf()
  shelf.place(detail(NEWER, '2026-12-26T11:30:00+08:00', 5))
  shelf.intent.start()
  releaseList([summary(NEWER, '2026-12-26T11:30:00+08:00', 1)])
  await shelf.pending
  const state = shelf.read()
  assert.deepEqual(
    state.books.map((book) => book.id),
    [NEWER],
  )
  assert.equal(state.books[0]?.coverPage, 5)
  assert.equal(state.selected, NEWER)
  assert.deepEqual(shelf.opens, [])
})

test('自动打开尚未返回时改选同名新书，晚到的旧书详情不能盖住当前选择', async () => {
  const older = summary(OLDER, '2026-12-26T08:00:00+08:00')
  const shelf = shelfHarness(async () => [older], true)
  await untilOpen(shelf.opens)
  shelf.place(detail(NEWER, '2026-12-26T11:30:00+08:00', 5))
  shelf.intent.start()
  shelf.releaseOpen(detail(OLDER, '2026-12-26T08:00:00+08:00', 1))
  await shelf.pending
  const state = shelf.read()
  assert.deepEqual(
    state.books.map((book) => book.id),
    [NEWER, OLDER],
  )
  assert.equal(state.selected, NEWER)
  assert.equal(state.applied, null)
})

test('空书架按服务端顺序自动打开第一本', async () => {
  const newest = summary(NEWER, '2026-12-26T11:30:00+08:00')
  const older = summary(OLDER, '2026-12-26T08:00:00+08:00')
  let opened = ''
  let books: StudioBookSummary[] = []
  let selected: string | null = null
  await loadInitialShelf({
    active: () => true,
    intent: createShelfIntent(),
    books: () => books,
    selectedId: () => selected,
    replaceBooks: (next) => {
      books = next
    },
    applyBook: (book) => {
      selected = book.id
      books = mergeBookSummary(books, book)
    },
    list: async () => [newest, older],
    open: async (bookId) => {
      opened = bookId
      return detail(bookId, bookId === NEWER ? (newest.created ?? '') : (older.created ?? ''), 1)
    },
  })
  assert.equal(opened, NEWER)
  assert.equal(selected, NEWER)
  assert.deepEqual(
    books.map((book) => book.id),
    [NEWER, OLDER],
  )
})

test('再次合并图书详情时保留该版本的封面页，不重置为第一页', () => {
  const merged = mergeBookSummary([], detail(NEWER, '2026-12-26T11:30:00+08:00', 5))
  assert.equal(merged[0]?.coverPage, 5)
  assert.equal(merged[0]?.created, '2026-12-26T11:30:00+08:00')
})

test('同名且页数相同的书可以单独分辨，页数不同不必再加编号', () => {
  const morning = summary(OLDER, '2026-12-26T08:00:00+08:00')
  const afternoon = summary(NEWER, '2026-12-26T11:30:00+08:00')
  const sameMinute = summary('cccccccccccccccc', '2026-12-26T08:00:30+08:00')
  const longer = summary(NEWER, '2026-12-26T11:30:00+08:00', 1, 7)
  const pair = [morning, afternoon]
  const labels = pair.map((book) => shelfBookLabel(book, pair))
  assert.equal(new Set(labels).size, 2)
  assert.ok(labels.every((label) => label.includes('同名书')))
  const collision = [morning, sameMinute].map((book) => shelfBookLabel(book, [morning, sameMinute]))
  assert.equal(new Set(collision).size, 2)
  assert.ok(collision[0]?.includes(OLDER.slice(-4)))
  assert.ok(collision[1]?.includes('cccccccccccccccc'.slice(-4)))
  const byLength = shelfBookLabel(morning, [morning, longer])
  assert.match(byLength, /6 页/)
  assert.equal(byLength.includes(OLDER.slice(-4)), false)
})

test('新的书架操作会使之前的自动打开令牌失效', () => {
  const intent: ShelfIntent = createShelfIntent()
  const first = intent.current()
  const next = intent.start()
  assert.equal(intent.isCurrent(first), false)
  assert.equal(intent.isCurrent(next), true)
  assert.equal(intent.current(), next)
})

test('开始导入时列表尚未返回，旧书可以入列但不能抢先成为当前书', async () => {
  const shelf = shelfHarness(async () => [summary(OLDER, '2026-12-26T08:00:00+08:00')])
  shelf.intent.start()
  await shelf.pending
  assert.deepEqual(shelf.opens, [])
  assert.equal(shelf.read().books[0]?.id, OLDER)
  assert.equal(shelf.read().selected, null)
})

test('用户已成功导入时，晚到的初始化异常不会覆盖成功状态', async () => {
  const shelf = shelfHarness(async () => {
    throw new Error('旧书架失效')
  })
  shelf.intent.start()
  shelf.place(detail(NEWER, '2026-12-26T11:30:00+08:00', 5))
  await shelf.pending
  assert.equal(shelf.read().selected, NEWER)
  const current = shelfHarness(async () => {
    throw new Error('当前书架失效')
  })
  await assert.rejects(current.pending, /当前书架失效/)
})
