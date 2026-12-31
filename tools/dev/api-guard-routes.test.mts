import assert from 'node:assert/strict'
import { test } from 'vitest'
import { checkInterfaces } from './api-guard-routes.mts'

const route = { route: 'GET /v1/workbench/books/:id', handler: 'Books.read' }
const read = {
  client: 'cy.books.read',
  method: 'GET',
  path: '/api/workbench/books/{bookId}',
  locations: ['books.ts:2', 'transport.ts:5'],
}
const empty = { routes: [], rows: [] }
const original = { routes: [route], rows: [read] }

test('新增接口必须双向接通，旧端点缺失与方法错配均阻断', () => {
  assert.deepEqual(checkInterfaces(empty, original).errors, [])
  assert.ok(checkInterfaces(empty, { ...original, rows: [] }).errors.length)
  assert.ok(checkInterfaces(empty, { ...original, routes: [] }).errors.length)
  assert.ok(checkInterfaces(original, empty).errors.length)
  assert.ok(checkInterfaces(empty, { ...original, rows: [{ ...read, method: 'POST' }] }).errors.length)
})

test('同一实现可复用，同一路径新增独立实现或重复挂载必须报告', () => {
  const alias = { ...read, client: 'cy.books.alias' }
  assert.deepEqual(checkInterfaces(original, { ...original, rows: [read, alias] }).errors, [])
  const copy = { ...alias, path: '/api/workbench/books/{other}', locations: ['copy.ts:2', 'transport.ts:5'] }
  const duplicate = checkInterfaces(original, { ...original, rows: [read, copy] })
  assert.ok(duplicate.errors.some((e) => e.includes('重复实现') && e.includes('copy.ts:2')))
  const conflict = { route: 'GET /v1/workbench/books/:other', handler: 'Other.read' }
  assert.ok(
    checkInterfaces(original, { ...original, routes: [route, conflict] }).errors.some((e) =>
      e.includes('重复挂载'),
    ),
  )
})

test('新增同路径不同动词各自登记，既有内部边界仍须可见', () => {
  const next = {
    routes: [route, { route: 'POST /v1/workbench/books/:id', handler: 'Books.update' }],
    rows: [read, { ...read, client: 'cy.books.update', method: 'POST', locations: ['write.ts:3'] }],
  }
  assert.deepEqual(checkInterfaces(original, next).errors, [])
  const onlyServer = { ...original, rows: [] }
  const result = checkInterfaces(onlyServer, onlyServer)
  assert.deepEqual(result.errors, [])
  assert.deepEqual(result.unmatchedRoutes, [route.route])
})

test('实际代理地址与授权直传分开，不能用签名传输覆盖服务端遗漏', () => {
  const canvas = {
    route: 'GET /v1/workbench/workspaces/:ws/workbenches/:workbench/canvases/:canvas',
    handler: 'Canvas.open',
  }
  const proxy = { ...read, path: '/api/ic/canvas/{workspaceId}/canvases/{canvasId}' }
  const grant = { ...read, path: '{grantUrl}' }
  assert.deepEqual(checkInterfaces(empty, { routes: [canvas], rows: [proxy, grant] }).errors, [])
  assert.ok(checkInterfaces(empty, { routes: [canvas], rows: [grant] }).errors.length)
})

test('旧的多实现合并一项再加一项也不能抵消，纯行号变化允许', () => {
  const other = { ...read, client: 'cy.books.old', locations: ['old.ts:3'] }
  const before = { ...original, rows: [read, other] }
  const moved = { ...read, locations: ['books.ts:8'] }
  assert.deepEqual(checkInterfaces(before, { ...original, rows: [moved, other] }).errors, [])
  const added = { ...read, client: 'cy.books.new', locations: ['new.ts:2'] }
  const after = { ...original, rows: [moved, { ...other, locations: moved.locations }, added] }
  assert.ok(checkInterfaces(before, after).errors.some((error) => error.includes('重复实现')))
})

test('新增静态路由不能借用通配模板，路径参数改名不能重复挂载', () => {
  const extra = { route: 'GET /v1/workbench/books/recent', handler: 'Books.recent' }
  const after = { ...original, routes: [route, extra] }
  assert.ok(checkInterfaces(original, after).errors.some((error) => error.includes(extra.route)))
  const recent = {
    ...read,
    client: 'cy.books.recent',
    path: '/api/workbench/books/recent',
    locations: ['books.ts:8'],
  }
  assert.deepEqual(checkInterfaces(original, { ...after, rows: [read, recent] }).errors, [])
})
