import { runAdapter } from '../adapter.mts'
import { access, statusOf, type Bench } from '../workbench-fixture.mts'
import { workbenchRole, type SampleRole } from '../sample-role.mts'
const { historyRetentionExpiry, historyIsRestorable } =
  await import('../../../apps/api/src/project-history/rules.ts')
type Input = { workbench: Bench; route: Bench | 'other'; role: SampleRole; body: Record<string, string> }
type Body = { project: { name: string; id: string; version: number } }
type Coexist = { workbench: Bench; create: Bench[]; name: string; rename: string }
async function coexist(input: Coexist) {
  const { service } = access('member')
  const ids = new Map<Bench, string>()
  for (const bench of input.create) {
    const created = await service.createProject('ws', bench, { name: input.name }, undefined)
    ids.set(bench, (created.body as Body).project.id)
  }
  const target = ids.get(input.workbench)
  if (!target) throw new Error('缺少待改名项目')
  await service.updateProject('ws', input.workbench, target, { name: input.rename }, undefined)
  const projects = []
  for (const [bench, id] of ids) {
    const current = await service.getProject('ws', bench, id, undefined)
    const { name, version } = (current.body as Body).project
    projects.push([name, version])
  }
  return { distinct: new Set(ids.values()).size, projects }
}
await runAdapter(async (input: Input | Coexist | { retention: [string, string] }) => {
  if ('retention' in input) {
    const [deletedAt, now] = input.retention
    return historyIsRestorable(
      { deletedAt, expiresAt: historyRetentionExpiry(deletedAt), purgedAt: null },
      new Date(now),
    )
  }
  if ('create' in input) return coexist(input)
  const { workbench, route, body } = input
  const role = workbenchRole(input.role)
  const { service, membership } = access('member')
  const created = await service.createProject('ws', workbench, { name: '同名' }, undefined)
  const { project } = created.body as Body
  membership.role = role
  for (const key of Object.keys(membership.grants)) membership.grants[key] = role
  const update = await statusOf(
    service.updateProject(
      route === 'other' ? 'ws2' : 'ws',
      route === 'other' ? workbench : route,
      project.id,
      body,
      undefined,
    ),
    ['PROJECT_FORBIDDEN', 'ROLE_FORBIDDEN', 'INVALID_INPUT'],
  )
  const current = await service.getProject('ws', workbench, project.id, undefined)
  const { name, version } = (current.body as Body).project
  return { created: [created.status, project.version], update, readback: [name, version] }
})
