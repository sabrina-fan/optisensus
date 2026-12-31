import { cookies } from 'next/headers.js'
import { readSessionCookie, resolveBusinessApiBase } from '../api-base.ts'
import { sameOriginRequest } from './boundary.ts'

export async function mediaAccess(request: Request, reject: (status: number) => Response) {
  if (request.method !== 'GET') return reject(405)
  if (!sameOriginRequest(request)) return reject(403)
  const cookie = readSessionCookie(await cookies())
  if (!cookie || /[;\s]/u.test(cookie)) return reject(401)
  const base = resolveBusinessApiBase()
  if (!base || request.signal.aborted) return reject(503)
  return { base, cookie }
}
