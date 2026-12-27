import type { KeyObject } from 'node:crypto'
import type { PlatformIdentity } from './identity-platform-stub.mts'

export type AssetsPlatformStubConfig = PlatformIdentity & {
  publicKey: KeyObject
  partSizeBytes?: number
  readGrantTtlSeconds?: number
  writeGrantTtlSeconds?: number
  readGrantScheme?: 'http' | 'https'
  readGrantHost?: () => string
  cors?: boolean
}

export type StorageScope = {
  ownerNamespace: string
  clientId: string
  environment: string | null
  tenantId: string
}

type HolderState = 'active' | 'released'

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
  scope: StorageScope
  status: 'pending' | 'completed'
  contentType: string
  maxBytes: number
  retentionClass: 'temp' | 'original' | 'result'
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
      hardExpiresAt: number
      revoked?: boolean
      scope: StorageScope
      versionId: string
      purpose: 'preview' | 'transfer'
      expiresAt: number
    }
  | {
      grantId: string
      kind: 'write'
      hardExpiresAt: number
      revoked?: boolean
      scope: StorageScope
      writeId: string
      expiresAt: number
    }

type Fault = { status: number; code: string; message: string }

export type RequestObservation = {
  method: string
  pathname: string
  ownerNamespace?: string
  actorId?: string
  scope?: string
}

type HoldEvent = {
  action: 'acquire' | 'release'
  versionId: string
  holderId: string
  ownerNamespace: string
  outcome: string
}

type ReadGrantObservation = {
  grantId: string
  versionId: string
  ownerNamespace: string
  actorId: string
  purpose: 'preview' | 'transfer'
}

type ReadCorruption = 'content-type' | 'content-length' | 'empty' | 'midstream-drop'

type InternalReadGate = {
  chunkSize?: number
  started: Promise<void>
  start: () => void
  firstChunk: Promise<void>
  first: () => void
  waitRelease: Promise<void>
  release: () => void
  aborted: Promise<void>
  abort: () => void
  finished: Promise<void>
  finish: () => void
}

type PausedRead = {
  readonly started: Promise<void>
  readonly firstChunk: Promise<void>
  release(): void
  readonly aborted: Promise<void>
  readonly finished: Promise<void>
}

type InternalHoldGate = {
  started: Promise<void>
  start: () => void
  waitRelease: Promise<void>
  release: () => void
}

type PausedHold = {
  readonly started: Promise<void>
  release(): void
}

export type FaultKind = 'upload' | 'hold' | 'release' | 'complete' | 'writeComplete' | 'cleanup' | 'read'

export type StubState = {
  deriveSources: Set<{ versionId: string; scope: StorageScope }>
  config: AssetsPlatformStubConfig
  partSizeBytes: number
  uploads: Map<string, StubUpload>
  versions: Map<string, StubVersion>
  grants: Map<string, StubGrant>
  writes: Map<string, StubWrite>
  storedContent: Set<string>
  requests: RequestObservation[]
  holdEvents: HoldEvent[]
  readGrants: ReadGrantObservation[]
  faults: Record<FaultKind, Fault | null>
  nextReadGate: InternalReadGate | null
  nextHoldGate: InternalHoldGate | null
  readCorruption: ReadCorruption | null
}

export type AssetsPlatformStub = {
  url: string
  requests: RequestObservation[]
  holdEvents: HoldEvent[]
  readGrants: ReadGrantObservation[]
  requestsFor(versionId: string): RequestObservation[]
  enableDeriveGrants(versionId: string): () => void
  revokeGrant(grantId: string): void
  failNext(kind: FaultKind, fault?: Partial<Fault>): void
  pauseNextHold(): PausedHold
  pauseNextRead(options?: { chunkSize?: number }): PausedRead
  corruptNextRead(mode: ReadCorruption): void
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
    retentionClass: StubVersion['retentionClass']
    ownerNamespace: string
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
