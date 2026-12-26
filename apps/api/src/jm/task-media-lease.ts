import { randomUUID } from 'node:crypto'
import { startLeaseHeartbeat } from '../worker-lease-heartbeat.js'

export const mediaLeaseOwner = 'jm-task-media'
const leaseMs = 30_000

export function lateCompensationId(id: string) {
  return id + '_late'
}

export function mediaLeaseExpiry() {
  return new Date(Date.now() + leaseMs)
}

export function mediaLease() {
  return {
    leaseOwner: mediaLeaseOwner,
    leaseToken: randomUUID(),
    leaseExpiresAt: mediaLeaseExpiry(),
  }
}

export function keepMediaLease(renew: (expiresAt: Date) => Promise<boolean>) {
  return startLeaseHeartbeat({ leaseMs, renew: () => renew(mediaLeaseExpiry()) })
}
