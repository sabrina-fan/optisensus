import { BookStudioApiError } from './book-studio-client-request.ts'

export type StudioBookSettings = {
  title?: string
  coverPage?: number
  dailyEnabled?: boolean
  dailyTime?: string
  keywords?: readonly (string | number)[]
}

export type StudioBookSchedule = {
  dailyEnabled?: boolean
  dailyTime?: string
  nextRunAt?: string | null
}

type SourceBook = { id: string; version: number }
type Update = StudioBookSettings & { expectedVersion: number }
type UpdatedBook = SourceBook & StudioBookSettings & { pageCount: number }

function reject(): never {
  throw new BookStudioApiError('INVALID_BOOK_INPUT', '请核对图书、版本与设置后再保存。', 400)
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function keyword(value: unknown) {
  if (typeof value !== 'string' && !Number.isFinite(value)) reject()
  return String(value).trim().slice(0, 100)
}

function keywordsOf(value: unknown) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 8) reject()
  const words = Array.from(value, keyword).filter(Boolean)
  if (!words.length) reject()
  return words
}

function dailyTime(value: unknown): value is string {
  return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(value)
}

function titleOf(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) reject()
  return value.trim().slice(0, 180)
}

function cleanSetting(key: string, value: unknown): StudioBookSettings {
  switch (key) {
    case 'title':
      return { title: titleOf(value) }
    case 'dailyTime':
      if (!dailyTime(value)) reject()
      return { dailyTime: value }
    case 'dailyEnabled':
      if (typeof value !== 'boolean') reject()
      return { dailyEnabled: value }
    case 'coverPage':
      if (!positive(value)) reject()
      return { coverPage: value }
    case 'keywords':
      return { keywords: keywordsOf(value) }
    default:
      return reject()
  }
}

export function settingsBody(base: string, book: SourceBook, changes: StudioBookSettings): Update {
  if (!/^\/api\/workbench\/workspaces\/[^/?#\\]+\/workbenches\/cy\/books$/u.test(base)) reject()
  if (!/^[0-9a-f]{16}$/u.test(book.id) || !positive(book.version)) reject()
  const entries = Object.entries(changes)
  if (!entries.length) reject()
  const body: Update = { expectedVersion: book.version }
  for (const [key, value] of entries) Object.assign(body, cleanSetting(key, value))
  return body
}

function samePatch(book: UpdatedBook, input: Update) {
  const { expectedVersion, keywords, ...fields } = input
  if (book.version !== expectedVersion + 1) return false
  if (keywords && JSON.stringify(book.keywords) !== JSON.stringify(keywords)) return false
  return Object.entries(fields).every(([key, value]) => book[key as keyof typeof fields] === value)
}

export function checkedSettings<Book extends UpdatedBook>(id: string, input: Update, book: Book): Book {
  if (
    book.id !== id ||
    !positive(book.version) ||
    !positive(book.pageCount) ||
    !positive(book.coverPage) ||
    book.coverPage > book.pageCount ||
    typeof book.dailyEnabled !== 'boolean' ||
    !dailyTime(book.dailyTime) ||
    !samePatch(book, input)
  ) {
    throw new BookStudioApiError('BOOK_STUDIO_RESPONSE_INVALID', '图书设置回执不符，请重新打开核对。', 502)
  }
  return book
}
