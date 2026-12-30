import { expect, test } from 'vitest'
import { checkAccess, permissions, validateRegistry } from './ownership.mts'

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
test('Prisma 投影与普通属性共存时只校验真正的 SQL 表访问', () => {
  const code =
    'await tx.bookJob.findMany({ select: { id: true } })\nconst update = input.update\nreturn { update }'
  expect(() => checkAccess(file, code, tables)).not.toThrow()
  for (const sql of ['UPDATE video_jobs SET state = 1', 'UPDATE\n"public".video_jobs AS v SET state = 1']) {
    expect(() => checkAccess(file, code + '\nconst sql = `' + sql + '`', tables)).toThrow(/public.video_jobs/)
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

test('同名表按 schema 隔离，Prisma 与 SQL 不能换库绕过', () => {
  const rows = [
    { ...book, schema: 'cy' },
    { ...video, schema: 'jm', table: book.table },
  ]
  const schema = 'model BookJob { id Int @id @@map("book_jobs") @@schema("jm") }'
  expect(() => checkAccess('prisma/schema.prisma', schema, rows)).toThrow(/数据所有权/)
  expect(() => checkAccess('prisma/schema.prisma', schema.replace('"jm"', '"cy"'), rows)).not.toThrow()
  expect(() => checkAccess(file, 'SELECT * FROM "cy".book_jobs', rows)).not.toThrow()
  for (const name of ['jm.book_jobs', 'book_jobs', '"CY".book_jobs'])
    expect(() => checkAccess(file, 'SELECT * FROM ' + name, rows)).toThrow(/数据所有权/)
  expect(permissions(rows)).toContain('"cy"."book_jobs"')
  expect(() => permissions([{ ...book, schema: 'bad;sql' }])).toThrow(/数据所有权/)
})

test('嵌套迁移只有所属模块能访问自身表，带引号的表名区分大小写', () => {
  const rows = [{ ...book, table: 'BookJobs' }]
  const sql = 'CREATE TABLE "BookJobs" (id int)'
  expect(() => checkAccess(book.owner + '/migrations/init.sql', sql, rows)).not.toThrow()
  expect(() => checkAccess(video.owner + '/migrations/init.sql', sql, rows)).toThrow(/数据所有权/)
  expect(() => checkAccess(file, 'SELECT * FROM BookJobs', rows)).toThrow(/数据所有权/)
  expect(() =>
    checkAccess('apps/web/prisma/schema.prisma', 'model BookJob { id Int @id @@map("BookJobs") }', rows),
  ).toThrow(/数据所有权/)
})

test('任意接收者名称都按登记归属校验，不依赖 prisma/db/tx/client 名称', () => {
  const allowed = book.owner + '/api/db.ts'
  const foreign = video.owner + '/api/db.ts'
  for (const statement of [
    'templateClient.bookJob.findFirst({})',
    'businessClient.bookJob.findMany()',
    'assetsClient.bookJob.updateMany({})',
    'await transaction.bookJob.create({})',
    'await transactionClient.bookJob.deleteMany({})',
    'await deps.client.bookJob.findUnique({})',
  ]) {
    expect(() => checkAccess(allowed, statement, tables)).not.toThrow()
    expect(() => checkAccess(foreign, statement, tables)).toThrow(/数据所有权/)
  }
  expect(() => checkAccess(allowed, 'bookClient.unknown.findMany()', tables)).toThrow(/数据所有权/)
})

test('中括号、解构和动态 SQL 有明确阻断', () => {
  for (const statement of [
    "client['bookJob'].findMany()",
    'client?.["bookJob"].findFirst({})',
    'const { bookJob } = bookClient; bookJob.findMany()',
    'const { bookJob: jobs } = templateClient; jobs.findMany()',
    'const sql = `SELECT * FROM ${table}`',
    'const sql = `UPDATE book_jobs SET state = ${state}`',
    'client[key].findMany()',
    'await client.$queryRawUnsafe("SELECT 1")',
  ]) {
    expect(() => checkAccess(file, statement, tables)).toThrow(/数据所有权/)
  }
  expect(() => checkAccess(file, "type Account = SyntheticGroup['account']", tables)).not.toThrow()
})

test('中央 infrastructure/database/prisma schema 与迁移按 schema 识别', () => {
  const row = { ...book, schema: 'business' }
  const schema = 'model BookJob { id Int @id @@map("book_jobs") @@schema("business") }'
  expect(() =>
    checkAccess('infrastructure/database/prisma/business/schema.prisma', schema, [row]),
  ).not.toThrow()
  expect(() =>
    checkAccess(
      'infrastructure/database/prisma/business/migrations/init.sql',
      'CREATE TABLE "business"."book_jobs" (id int)',
      [row],
    ),
  ).not.toThrow()
  expect(() => checkAccess('infrastructure/database/prisma/auth/schema.prisma', schema, [row])).toThrow(
    /数据所有权/,
  )
  expect(() =>
    checkAccess(
      'infrastructure/database/prisma/business/migrations/init.sql',
      'CREATE TABLE "auth"."book_jobs" (id int)',
      [row],
    ),
  ).toThrow(/数据所有权/)
})

test('同一 Prisma 访问名可在不同 schema 登记，同 schema 仍冲突', () => {
  const authInvitation = {
    owner: 'platform/auth',
    schema: 'auth',
    table: 'invitation',
    model: 'invitation',
    role: 'auth_app',
  }
  const businessInvitation = {
    owner: 'platform/identity',
    schema: 'business',
    table: 'invitations',
    model: 'invitation',
    role: 'identity_app',
  }
  expect(() => permissions([authInvitation, businessInvitation])).not.toThrow()
  expect(() =>
    permissions([authInvitation, { ...businessInvitation, schema: 'auth', table: 'other_invitations' }]),
  ).toThrow(/数据所有权/)
})

test('登记源码映射决定文件归属，显式边界跳过且不扩大普通目录', () => {
  const rows = [
    {
      owner: 'platform/auth',
      schema: 'auth',
      table: 'invitation',
      model: 'invitation',
      role: 'auth_app',
    },
    {
      owner: 'platform/identity',
      schema: 'business',
      table: 'invitations',
      model: 'invitation',
      role: 'identity_app',
    },
  ]
  const sources = {
    'platform/auth': ['infrastructure/database/src/auth-ops.mts'],
    'platform/identity': ['apps/api/src/access-invitation-store.ts'],
  }
  const boundaries = {
    admin: ['infrastructure/database/src/fixture.mts'],
    test: ['infrastructure/database/support/'],
  }
  const authFile = 'infrastructure/database/src/auth-ops.mts'
  const identityFile = 'apps/api/src/access-invitation-store.ts'
  expect(() =>
    checkAccess(authFile, 'deps.client.invitation.findUnique({})', rows, { sources }),
  ).not.toThrow()
  expect(() =>
    checkAccess(identityFile, 'businessClient.invitation.findMany()', rows, { sources }),
  ).not.toThrow()
  expect(() =>
    checkAccess('platform/auth/src/other.ts', 'client.invitation.findUnique({})', rows, { sources }),
  ).toThrow(/数据所有权/)
  expect(() =>
    checkAccess('infrastructure/database/src/fixture.mts', 'client.invitation.findMany()', rows, {
      sources,
      boundaries,
    }),
  ).not.toThrow()
  expect(() =>
    checkAccess('infrastructure/database/support/role-boundary.mts', 'client.invitation.findMany()', rows, {
      sources,
      boundaries,
    }),
  ).not.toThrow()
  expect(() =>
    checkAccess('infrastructure/database/src/summary.mts', 'client.invitation.findMany()', rows, {
      sources,
      boundaries,
    }),
  ).toThrow(/数据所有权/)
})

test('IC-CLIPBOARD-CROSS 仅指定的 API 夹具可见证登记的外部表，保留普通所有权校验', () => {
  const fixture = 'apps/api/test/canvas-clipboard-http.mts'
  const source = 'apps/api/src/canvas-clipboard-store.ts'
  const rows = [
    { owner: 'platform/canvas', schema: 'business', table: 'copies', model: 'copy', role: 'canvas_app' },
    { owner: 'platform/assets', schema: 'business', table: 'assets', model: 'asset', role: 'assets_app' },
    { owner: 'platform/assets', schema: 'business', table: 'orders', model: 'order', role: 'assets_app' },
  ]
  const sources = { 'platform/canvas': [source, fixture], 'platform/assets': ['apps/api/src/assets.ts'] }
  const configuration = { tables: rows, sources, testTables: { [fixture]: ['business.assets'] } }
  const registry = validateRegistry(configuration)
  const check = (path: string, query: string) => checkAccess(path, query, rows, registry)
  expect(() => check(fixture, 'db.copy.count({})')).not.toThrow()
  expect(() => check(fixture, 'db.asset.updateMany({})')).not.toThrow()
  expect(() => check(fixture, 'SELECT * FROM business.assets')).not.toThrow()
  expect(() => check(fixture, 'db.order.findFirst({})')).toThrow(/数据所有权/)
  expect(() => check(fixture, 'SELECT * FROM business.orders')).toThrow(/数据所有权/)
  for (const other of [source, fixture + '.mts', 'apps/api/test/other.mts'])
    expect(() => check(other, 'db.asset.findFirst({})')).toThrow(/数据所有权/)
  for (const testTables of [
    { [source]: ['business.assets'] },
    { 'apps/api/test/': ['business.assets'] },
    { 'apps/api/test/other.mts': ['business.assets'] },
    { [fixture]: ['business.unknown'] },
    { [fixture]: ['business.assets', 'business.assets'] },
    { [fixture]: [] },
  ])
    expect(() => validateRegistry({ ...configuration, testTables })).toThrow(/数据所有权/)
})

test('登记文件必须给出唯一源码映射，边界仅限显式数据库管理或测试路径', () => {
  const rows = [
    { owner: 'platform/auth', schema: 'auth', table: 'invitation', model: 'invitation', role: 'auth_app' },
  ]
  const valid = {
    tables: rows,
    sources: { 'platform/auth': ['infrastructure/database/src/auth-account-ops.mts'] },
    boundaries: {
      admin: ['infrastructure/database/src/fixture.mts'],
      test: ['infrastructure/database/support/'],
    },
  }
  expect(() => validateRegistry(valid)).not.toThrow()
  for (const change of [
    [],
    { tables: [], sources: {} },
    { tables: rows, sources: {} },
    {
      tables: rows,
      sources: {
        'platform/auth': ['infrastructure/database/src/auth-account-ops.mts'],
        'platform/identity': ['infrastructure/database/src/auth-account-ops.mts'],
      },
    },
    { tables: rows, sources: valid.sources, boundaries: { admin: ['apps/api/src/index.ts'] } },
    {
      tables: rows,
      sources: valid.sources,
      boundaries: { admin: ['infrastructure/database/test/'] },
    },
    {
      tables: rows,
      sources: valid.sources,
      boundaries: { test: ['infrastructure/database/src/fixture.mts'] },
    },
    { ...valid, extra: true },
    { tables: rows, sources: valid.sources, boundaries: { test: ['infrastructure/database/prisma/'] } },
    {
      tables: rows,
      sources: valid.sources,
      boundaries: { admin: ['infrastructure/database/src/auth-account-ops.mts'] },
    },
    {
      tables: rows,
      sources: valid.sources,
      boundaries: {
        admin: ['infrastructure/database/support/'],
        test: ['infrastructure/database/support/role-boundary.mts'],
      },
    },
  ]) {
    expect(() => validateRegistry(change)).toThrow(/数据所有权/)
  }
})

test('函数撤权的 PUBLIC 是角色，函数体和相邻语句中的表仍受所有权检查', () => {
  const migration = book.owner + '/migration.sql'
  const revoke = 'REVOKE ALL ON FUNCTION business.bind_node(jsonb) FROM PUBLIC;'
  const body =
    'CREATE FUNCTION business.read_node() RETURNS int LANGUAGE sql AS $$ SELECT id FROM video_jobs $$;'
  expect(() => checkAccess(migration, revoke, tables)).not.toThrow()
  expect(() => checkAccess(migration, 'SELECT * FROM book_jobs;\n' + revoke, tables)).not.toThrow()
  expect(() => checkAccess(migration, 'REVOKE EXECUTE ON FUNCTION f() FROM PUBLIC;', tables)).not.toThrow()
  for (const [source, denied] of [
    [body + revoke, 'public.video_jobs'],
    [revoke + 'SELECT * FROM video_jobs;', 'public.video_jobs'],
    ['SELECT * FROM unknown_table;' + revoke, 'public.unknown_table'],
    [revoke + 'SELECT * FROM "public";', 'public.public'],
    ['SELECT * FROM public;' + revoke, 'public.public'],
    [revoke + 'SELECT * FROM public.video_jobs;', 'public.video_jobs'],
  ] as const) {
    expect(() => checkAccess(migration, source, tables)).toThrow(denied)
  }
})

test('函数撤权角色列表不是表名，同名表和函数体仍按归属检查', () => {
  const migration = book.owner + '/migration.sql'
  const revoke =
    'REVOKE ALL ON FUNCTION business.bind_ic_canvas_import_resources(jsonb) FROM canvas_app, PUBLIC;'
  expect(() => checkAccess(migration, revoke, tables)).not.toThrow()
  for (const table of ['canvas_app', 'video_jobs', 'business.unknown_table']) {
    const body = `CREATE FUNCTION f() RETURNS int LANGUAGE sql AS $$ SELECT id FROM ${table} $$;`
    expect(() => checkAccess(migration, body + revoke, tables)).toThrow(table)
    expect(() => checkAccess(migration, revoke + `SELECT id FROM ${table}`, tables)).toThrow(table)
  }
})

test('IC-CLIPBOARD-CROSS 的空值比较和 JSON 数组展开不访问表，仍核验子查询和同名表', () => {
  const migration = book.owner + '/migration.sql'
  const comparison =
    'IF snapshot.id IS DISTINCT FROM v_target_id OR version IS NOT DISTINCT FROM v_version + 1 THEN'
  const expansion = "SELECT value FROM jsonb_array_elements(COALESCE(body->'assets', '[]'::jsonb))"
  const check = (source: string) => checkAccess(migration, source, tables)
  expect(() => check(comparison)).not.toThrow()
  expect(() => check(expansion)).not.toThrow()
  expect(() => check(comparison + ' SELECT * FROM book_jobs; END IF;')).not.toThrow()
  for (const [source, denied] of [
    [comparison + ' SELECT * FROM v_target_id; END IF;', 'public.v_target_id'],
    ['IF id IS DISTINCT FROM (SELECT id FROM video_jobs) THEN', 'public.video_jobs'],
    ['SELECT * FROM jsonb_array_elements((SELECT items FROM video_jobs))', 'public.video_jobs'],
    [expansion + ' JOIN video_jobs ON TRUE', 'public.video_jobs'],
    ['SELECT * FROM jsonb_array_elements', 'public.jsonb_array_elements'],
    ['SELECT * FROM public.jsonb_array_elements', 'public.jsonb_array_elements'],
    ['INSERT INTO jsonb_array_elements(id) VALUES (1)', 'public.jsonb_array_elements'],
  ] as const)
    expect(() => check(source)).toThrow(denied)
})

test('触发器事件检查 ON 后的目标表，行字段比较保留子查询的表访问', () => {
  const migration = 'infrastructure/database/prisma/business/migrations/test/migration.sql'
  const rows = [
    { ...book, schema: 'business', table: 'canvas_projects' },
    { ...video, schema: 'auth' },
  ]
  const trigger = (target: string) => `CREATE TRIGGER guard_ic_canvas_import_digest
    BEFORE INSERT OR UPDATE ON ${target}
    FOR EACH ROW EXECUTE FUNCTION business.guard_ic_canvas_import_digest();`
  const body = 'IF NEW.version IS DISTINCT FROM OLD.version THEN RETURN NEW; END IF;'
  const allowed = trigger('business.canvas_projects')
  expect(() => checkAccess(migration, allowed, rows)).not.toThrow()
  expect(() => checkAccess(migration, body + allowed, rows)).not.toThrow()
  for (const target of ['auth.video_jobs', 'business.unknown_table']) {
    expect(() => checkAccess(migration, trigger(target), rows)).toThrow(target)
    expect(() => checkAccess(migration, allowed + `UPDATE ${target} SET id=1`, rows)).toThrow(target)
    expect(() =>
      checkAccess(
        migration,
        `IF NEW.id IS DISTINCT FROM (SELECT id FROM ${target}) THEN RETURN OLD; END IF;`,
        rows,
      ),
    ).toThrow(target)
  }
})

test('SH-ROLES 约束触发器按目标表检查，UPDATE OF 列表不引入虚构表名', () => {
  const migration = 'infrastructure/database/prisma/business/migrations/test/migration.sql'
  const rows = [
    { ...book, schema: 'business', table: 'workspaces' },
    { ...video, schema: 'auth' },
  ]
  const constraint = (table: string) => `CREATE CONSTRAINT TRIGGER role_switch
    AFTER UPDATE OF scoped_roles ON ${table}
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.scoped_roles <> NEW.scoped_roles)
    EXECUTE FUNCTION business.check_role_switch();`
  const multiple = (table: string) => `CREATE TRIGGER "switch"
    BEFORE INSERT OR UPDATE OF "scope", role OR DELETE ON ${table}
    FOR EACH ROW EXECUTE FUNCTION business.check_membership();`
  for (const trigger of [constraint, multiple]) {
    const allowed = trigger('business.workspaces')
    expect(() => checkAccess(migration, allowed, rows)).not.toThrow()
    for (const foreign of ['auth.video_jobs', 'business.unknown_table']) {
      expect(() => checkAccess(migration, trigger(foreign), rows)).toThrow(foreign)
      expect(() => checkAccess(migration, allowed + 'UPDATE ' + foreign + ' SET role = 1;', rows)).toThrow(
        foreign,
      )
    }
  }
})
