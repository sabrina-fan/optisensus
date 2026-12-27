import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Client } from 'pg'
import { startTestPostgres } from '../support/container.mts'
import { connectGeneratedClient, replaceIcSkills } from '../src/index.mts'

const migration = (name: string) =>
  readFile(new URL('../prisma/business/migrations/' + name + '/migration.sql', import.meta.url), 'utf8')

test('IC-010 旧正文原样升级，技能默认空，版本只随白名单内容变化', async (t) => {
  const pg = await startTestPostgres()
  const db = new Client({ connectionString: pg.adminUrl })
  const client = await connectGeneratedClient('business', pg.adminUrl)
  t.after(async () => {
    await client.$disconnect()
    await db.end()
    await pg.stop()
  })
  await db.connect()
  await db.query("SET TIME ZONE 'UTC'")
  await db.query('CREATE SCHEMA business')
  if (!(await db.query("SELECT 1 FROM pg_roles WHERE rolname='identity_app'")).rowCount)
    await db.query('CREATE ROLE identity_app')
  await db.query(await migration('20261231170000_ic_system_prompts'))
  const text = '\u001eIC_SYSTEM_SKILLS_V1\n["合成正文",[],"version"]'
  const insert = (id: string) =>
    db.query(
      `INSERT INTO business.ic_system_prompts
    (id, workspace_id, owner_namespace, image, video, text, workflow, workflow_agent, updated_by_user_id, updated_at)
    VALUES ($1,$1,'ns','图','影',$2,'流程','助手','owner',now())`,
      [id, text],
    )
  await insert('old')
  const old = async () =>
    (await db.query<Record<string, unknown>>("SELECT * FROM business.ic_system_prompts WHERE id='old'"))
      .rows[0]
  const original = await old()
  await db.query(await migration('20261231180000_ic_system_skills'))
  assert.deepEqual(await old(), { ...original, skills: [], skills_version: '0' })
  await insert('new')
  assert.deepEqual(
    (await db.query("SELECT skills,skills_version FROM business.ic_system_prompts WHERE id='new'")).rows,
    [{ skills: [], skills_version: '0' }],
  )
  const row = await client.icSystemPrompts.findUnique({ where: { id: 'old' } })
  assert.ok(row)
  const update = (skills: unknown[]) =>
    client.$transaction((tx) =>
      replaceIcSkills(
        tx,
        {
          workspaceId: 'old',
          ownerNamespace: 'ns',
        },
        skills,
        row.updatedAt,
      ),
    )
  const config = [{ id: 'story', enabled: true, instruction: '仅供合成测试', files: [] }]
  await update(config)
  await db.query("UPDATE business.ic_system_prompts SET image='新图' WHERE id='old'")
  await update(config)
  assert.deepEqual(await old(), { ...original, image: '新图', skills: config, skills_version: '1' })
  await update([])
  assert.deepEqual(await old(), { ...original, image: '新图', skills: [], skills_version: '2' })
  await assert.rejects(db.query("UPDATE business.ic_system_prompts SET skills='{}'"), { code: '23514' })
})
