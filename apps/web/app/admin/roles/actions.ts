'use server'
import { revalidatePath } from 'next/cache.js'
import { redirect } from 'next/navigation.js'
import { asRecord } from '../../../lib/identity-client.ts'
import { bench, id, request, role, rolePath, spacesPath } from './access.ts'

function text(data: FormData, field: string) {
  const raw = data.get(field)
  return typeof raw === 'string' ? raw.trim() : ''
}

async function account(data: FormData) {
  const email = text(data, 'email')
  switch (text(data, 'action')) {
    case 'space':
      return request(spacesPath, { name: text(data, 'name') })
    case 'user':
      return request('/v1/admin/users', { name: text(data, 'name'), email, password: data.get('password') })
    case 'grant':
      return request('/v1/admin/platform-admins', { email })
    case 'revoke': {
      const lookup = await request(spacesPath + '/lookup', { email })
      if (!lookup?.ok) return lookup
      return request('/v1/admin/platform-admins/' + id(asRecord(lookup.data?.user)?.id), undefined, 'DELETE')
    }
    default:
      throw Error('无效操作')
  }
}

async function assign(path: string, data: FormData, workbench: string, entitlementId: string) {
  let userId = text(data, 'userId')
  if (!userId) {
    const found = await request(spacesPath + '/lookup', { email: text(data, 'email') })
    if (!found?.ok) return found
    userId = id(asRecord(found.data?.user)?.id)
  }
  const selected = text(data, 'role')
  return request(path + '/assign', {
    userId: id(userId),
    workbench,
    entitlementId,
    role: selected === 'remove' ? null : role(selected),
  })
}

async function change(data: FormData, space: string) {
  const path = rolePath(space)
  const action = text(data, 'action')
  if (action === 'activate') return request(path + '/activate', { revision: text(data, 'revision') })
  const workbench = bench(data.get('workbench'))
  const entitlementId = text(data, 'entitlementId')
  if (action === 'opening')
    return request(path + '/opening', { workbench, entitlementId: entitlementId || null })
  if (action === 'assign') return assign(path, data, workbench, id(entitlementId))
  throw Error('无效操作')
}

function outcome(reply: Awaited<ReturnType<typeof request>>) {
  if (reply?.ok) return 'done'
  switch (reply?.data?.code) {
    case 'LAST_PLATFORM_ADMIN':
      return 'protected'
    case 'ACCOUNT_NOT_FOUND':
      return 'missing'
    case 'ROLE_STATE_CHANGED':
      return 'stale'
    default:
      return reply?.status === 403 ? 'denied' : 'failed'
  }
}

export async function update(data: FormData) {
  const space = text(data, 'space')
  const result = space ? await change(data, id(space)) : await account(data)
  if (result?.status === 401) redirect('/login')
  const params = new URLSearchParams({ notice: outcome(result) })
  if (space) params.set('space', space)
  if (data.has('only')) params.set('only', bench(data.get('only')))
  revalidatePath('/admin/roles')
  redirect('/admin/roles?' + params.toString())
}
