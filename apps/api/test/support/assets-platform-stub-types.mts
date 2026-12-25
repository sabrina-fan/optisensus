import type { KeyObject } from 'node:crypto'
import type { PlatformIdentity } from './identity-platform-stub.mts'

export type AssetsPlatformStubConfig = PlatformIdentity & {
  publicKey: KeyObject
  partSizeBytes?: number
  readGrantTtlSeconds?: number
  writeGrantTtlSeconds?: number
  readGrantScheme?: 'http' | 'https'
  cors?: boolean
}

export type StorageScope = {
  ownerNamespace: string
  clientId: string
  environment: string | null
  tenantId: string
}

export type HolderState = 'active' | 'released'

export type StubHold = {
  versionId: string
  holderId: string
  state: HolderState
  createdAt: string
  releasedAt?: string
}

export type StubVersion = {
  versionId: string
  scope: StorageScope
  status: 'ready' | 'pending_delete' | 'deleted'
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  retentionClass: 'temp' | 'original' | 'result'
  bytes: Buffer
  deduplicated: boolean
  holds: Map<string, StubHold>
  createdAt: string
}

export type StubUpload = {
  uploadId: string
  scope: StorageScope
  status: 'pending' | 'ready'
  fileName: string
  contentType: string
  byteSize: number
  retentionClass: 'temp' | 'original' | 'result'
  partSizeBytes: number
  partCount: number
  parts: Map<number, Buffer>
  expiresAt: number
  versionId?: string
}

export type StubWrite = {
  writeId: string
  grantId: string
  scope: StorageScope
  status: 'pending' | 'completed'
  contentType: string
  maxBytes: number
  retentionClass: 'temp' | 'original' | 'result'
  expiresAt: number
  bytes?: Buffer
  versionId?: string
}

export type StubGrant =
  | {
      grantId: string
      kind: 'upload'
      scope: StorageScope
      uploadId: string
      expiresAt: number
      revoked: boolean
    }
  | {
      grantId: string
      kind: 'read'
      scope: StorageScope
      versionId: string
      purpose: 'preview' | 'transfer'
      expiresAt: number
    }
  | {
      grantId: string
      kind: 'write'
      scope: StorageScope
      writeId: string
      expiresAt: number
    }

export type Fault = { status: number; code: string; message: string }

export type RequestObservation = {
  method: string
  pathname: string
  ownerNamespace?: string
  actorId?: string
  scope?: string
}

export type HoldEvent = {
  action: 'acquire' | 'release'
  versionId: string
  holderId: string
  ownerNamespace: string
  outcome: string
}

export type FaultKind = 'hold' | 'release' | 'complete' | 'writeComplete' | 'cleanup'

export type StubState = {
  config: AssetsPlatformStubConfig
  partSizeBytes: number
  uploads: Map<string, StubUpload>
  versions: Map<string, StubVersion>
  grants: Map<string, StubGrant>
  writes: Map<string, StubWrite>
  storedContent: Set<string>
  requests: RequestObservation[]
  holdEvents: HoldEvent[]
  faults: Record<FaultKind, Fault | null>
}

export type AssetsPlatformStub = {
  url: string
  requests: RequestObservation[]
  holdEvents: HoldEvent[]
  requestsFor(versionId: string): RequestObservation[]
  failNext(kind: FaultKind, fault?: Partial<Fault>): void
  activeHolds(versionId: string): string[]
  isHeld(versionId: string, holderId: string): boolean
  version(versionId: string): {
    versionId: string
    status: StubVersion['status']
    sha256: string
    byteSize: number
    contentType: string
    fileName: string
    deduplicated: boolean
    activeHolds: string[]
  } | null
  markPendingDelete(versionId: string): boolean
  ageVersion(versionId: string, ageMs: number): boolean
  seedHold(versionId: string, holderId: string): boolean
  seedUnregisteredVersion(input: {
    ownerNamespace: string
    versionId?: string
    bytes: Buffer
    contentType: string
    fileName: string
    retentionClass?: StubVersion['retentionClass']
    status?: StubVersion['status']
  }): string
  close: () => Promise<void>
}
