import { expect, test } from 'vitest'
import { checkAccess, permissions } from './ownership.mts'

const book = { owner: 'modules/cy-studio/book', table: 'book_jobs', model: 'bookJob', role: 'book_app' }
const video = { owner: 'modules/jimeng/video', table: 'video_jobs', model: 'videoJob', role: 'video_app' }
const tables = [book, video]
const file = book.owner + '/api/infrastructure/db.ts'
test('同模块可用自己的表，其他模块不可直接读写，未登记拒绝', () => {
  expect(() => checkAccess(file, 'await prisma.bookJob.findMany()', tables)).not.toThrow()
  expect(() => checkAccess(file, 'const sql = "UPDATE public.book_jobs SET state = 1"', tables)).not.toThrow()
  for (const statement of [
    'tx.videoJob.create({})',
    'this.prisma.videoJob.findMany()',
    'SELECT * FROM "public"."video_jobs"',
    'INSERT INTO video_jobs VALUES (1)',
    'UPDATE video_jobs SET id=1',
    'DELETE FROM video_jobs',
    'SELECT * FROM book_jobs JOIN video_jobs ON true',
    'TRUNCATE video_jobs',
    'SELECT * FROM unregistered',
    'prisma.unknown.findMany()',
  ]) {
    expect(() => checkAccess(file, statement, tables)).toThrow(/数据所有权/)
  }
})
test('登记表、模型不得冲突，模块间不得共享数据库角色', () => {
  for (const change of [
    { table: book.table },
    { role: book.role },
    { model: book.model },
    { role: 'bad; DROP TABLE x' },
  ]) {
    expect(() => permissions([book, { ...video, ...change }])).toThrow(/数据所有权/)
  }
})

test('仅中央迁移可以创建已登记的表，普通脚本不可借目录越权', () => {
  expect(() =>
    checkAccess('prisma/migrations/init.sql', 'CREATE TABLE book_jobs (id int)', tables),
  ).not.toThrow()
  expect(() => checkAccess('prisma/access.ts', 'prisma.videoJob.findFirst()', tables)).toThrow(/数据所有权/)
  expect(() =>
    checkAccess('prisma/schema.prisma', 'model BookJob { id Int @id @@map("book_jobs") }', tables),
  ).not.toThrow()
  expect(() =>
    checkAccess('prisma/schema.prisma', 'model BookJob { id Int @id @@map("video_jobs") }', tables),
  ).toThrow(/数据所有权/)
  expect(() => checkAccess(file, 'client.videoJob.findFirst()', tables)).toThrow(/数据所有权/)
  expect(() => checkAccess(file, 'const sql="UPDATE video_jobs AS v SET state = 1"', tables)).toThrow(
    /数据所有权/,
  )
})
