import type { SoundActionKind } from '../sound/types.ts'

export type CyCc0Mode = 'live' | 'fixture'
export type CyCc0State = 'disabled' | 'unavailable' | 'syncing' | 'ready' | 'offline'
export type CyCc0AudioFormat = 'wav' | 'mp3'

export type CyCc0CatalogEntry = {
  assetId: string
  versionId: string
  pageUrl: string
  downloadUrl: string
  title: string
  author: string
  license: 'CC0-1.0'
  licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/'
  reviewStatus: 'approved'
  format: CyCc0AudioFormat
  contentType: 'audio/wav' | 'audio/mpeg'
  bytes: number
  sha256: string
  durationSeconds: number
  terms: readonly string[]
  kinds: readonly SoundActionKind[]
  usageScope: 'cy-action-effect'
  verifiedAt: string
}

export type CyCc0PublicStatus = {
  configured: boolean
  onlineEnabled: boolean
  mode: CyCc0Mode | 'disabled'
  fixture: boolean
  state: CyCc0State
  itemCount: number
  updatedAt: string | null
  nextRefreshAt: string | null
  rejectedCount: number
  message: string
}

export type CyCc0StoredStatus = {
  formatVersion: 1
  state: CyCc0State
  mode: CyCc0Mode
  itemCount: number
  updatedAt: string | null
  nextRefreshAt: string | null
  rejectedCount: number
  fingerprint: string | null
}

export type CyCc0QueryCache = {
  formatVersion: 1
  word: string
  fetchedAt: string
  urls: readonly string[]
}

export type CyCc0CatalogSnapshot = {
  version: number
  fingerprint: string
  syncedAt: string
  entries: readonly CyCc0CatalogEntry[]
  mode: CyCc0Mode
}

export type CyCc0CatalogMetadata = {
  formatVersion: 1
  mode: CyCc0Mode
  fingerprint: string
  syncedAt: string
  rejectedCount: number
  entries: readonly CyCc0CatalogEntry[]
}
