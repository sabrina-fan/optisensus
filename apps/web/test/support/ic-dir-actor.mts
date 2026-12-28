import { createHash } from 'node:crypto'
import { expect, type Page, type Request } from '@playwright/test'
import { UE_ACTOR } from '../../app/ic-005/director-lab/fixtures.ts'

// Check before navigating away. A total across two opens can mask a duplicate followed by a missed load.
export function observeActor(page: Page) {
  const requests: Request[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/ic/director/actor') requests.push(request)
  })
  return async () => {
    expect(requests).toHaveLength(1)
    const request = requests.shift()!
    expect(request.method()).toBe('POST')
    const response = await request.response()
    expect(response?.status()).toBe(200)
    const bytes = await response!.body()
    expect(bytes.length).toBe(UE_ACTOR.bytes)
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(UE_ACTOR.sha256)
  }
}
