import type { PermissionContext } from './permissions-http-flow.mts'
import {
  createNamedProject,
  createSyntheticGroup,
  type ProjectIdentity,
  type SyntheticGroup,
} from './projects-http-flow.mts'
import { createEntry } from './gallery-http-client.mts'
import type { GalleryAuthorizationView, GalleryEntryView } from './gallery-http-types.mts'

export const FUTURE = '2030-01-01T00:00:00.000Z'
export const PAST = '2020-01-01T00:00:00.000Z'

export const entryKeys = [
  'OPUS-001',
  'LOCAL-PET-HOOK',
  'ADAPTED-001',
  'HUB-EXAMPLE',
  'UNAUTHORIZED-001',
  'EXPIRED-001',
  'ESCAPE-001',
] as const

export function authorized(licenseId: string, expiresAt = FUTURE): GalleryAuthorizationView {
  return { status: 'authorized', scope: '合成授权范围', licenseId, expiresAt }
}

export function unauthorized(scope = '未授权合成'): GalleryAuthorizationView {
  return { status: 'unauthorized', scope, licenseId: null, expiresAt: null }
}

export function expired(licenseId: string, scope = '过期合成授权'): GalleryAuthorizationView {
  return { status: 'expired', scope, licenseId, expiresAt: PAST }
}

export async function galleryGroup(
  ctx: PermissionContext,
  label: string,
  workbench: SyntheticGroup['workbench'] = 'cy',
): Promise<SyntheticGroup> {
  return createSyntheticGroup(ctx, label, workbench)
}

export async function galleryProject(
  ctx: PermissionContext,
  group: SyntheticGroup,
  name: string,
): Promise<ProjectIdentity> {
  return createNamedProject(ctx, group, name)
}

type EntrySeed = {
  entryKey: string
  library: string
  name: string
  family: string
  note: string
  coverSource: string
  previewSource: string | null
  authorization: GalleryAuthorizationView
}

const ENTRY_SEEDS: readonly EntrySeed[] = [
  {
    entryKey: 'OPUS-001',
    library: 'opus',
    name: '原库参考样片',
    family: 'OPUS',
    note: '带原库样片的合成风格',
    coverSource: 'source',
    previewSource: 'source',
    authorization: authorized('LIC-OPUS-001'),
  },
  {
    entryKey: 'LOCAL-PET-HOOK',
    library: 'local',
    name: '本地示意封面',
    family: 'LOCAL',
    note: '只有示意封面，可绑定风格但不可作参考片',
    coverSource: 'illustration',
    previewSource: null,
    authorization: authorized('LIC-LOCAL-001'),
  },
  {
    entryKey: 'ADAPTED-001',
    library: 'hub',
    name: '旧版近似演示',
    family: 'HUB',
    note: '旧版近似样片，不可作参考',
    coverSource: 'illustration',
    previewSource: 'adapted',
    authorization: authorized('LIC-ADAPTED-001'),
  },
  {
    entryKey: 'HUB-EXAMPLE',
    library: 'hub',
    name: '本地演示样片',
    family: 'HUB',
    note: '本地演示样片，不可作参考',
    coverSource: 'hub-example',
    previewSource: 'hub-example',
    authorization: authorized('LIC-HUB-001'),
  },
  {
    entryKey: 'UNAUTHORIZED-001',
    library: 'studio',
    name: '未授权条目',
    family: 'STUDIO',
    note: '未授权，不能引用',
    coverSource: 'source',
    previewSource: 'source',
    authorization: unauthorized(),
  },
  {
    entryKey: 'EXPIRED-001',
    library: 'showreel',
    name: '过期授权条目',
    family: 'SHOWREEL',
    note: '授权已过期，不能引用',
    coverSource: 'source',
    previewSource: 'source',
    authorization: authorized('LIC-EXPIRED-001', PAST),
  },
  {
    entryKey: 'ESCAPE-001',
    library: 'catalog',
    name: '<script>alert(1)</script>',
    family: 'CATALOG',
    note: '验证媒体文本转义',
    coverSource: 'catalog',
    previewSource: null,
    authorization: authorized('LIC-ESCAPE-001'),
  },
]

export type SeededEntries = Record<(typeof entryKeys)[number], GalleryEntryView>

export function entryBody(seed: EntrySeed): Record<string, unknown> {
  return {
    entryKey: seed.entryKey,
    library: seed.library,
    kind: 'style',
    name: seed.name,
    family: seed.family,
    note: seed.note,
    coverSource: seed.coverSource,
    previewSource: seed.previewSource,
    authorization: seed.authorization,
  }
}

export async function seedEntries(ctx: PermissionContext, group: SyntheticGroup): Promise<SeededEntries> {
  const entries: Record<string, GalleryEntryView> = {}
  for (const seed of ENTRY_SEEDS) {
    entries[seed.entryKey] = await createEntry(ctx, group, entryBody(seed))
  }
  return entries as SeededEntries
}

export function unauthorizedTemplateBody(): Record<string, unknown> {
  return {
    name: '显式未授权模板',
    style: {
      entryId: 'LOCAL-PET-HOOK',
      library: 'local',
      kind: 'style',
      name: '未授权合成风格',
      family: 'LOCAL',
      note: '模板快照带未授权信息',
    },
    cover: { source: 'illustration', label: '示意封面' },
    preview: null,
    authorization: unauthorized(),
  }
}

export function expiredTemplateBody(): Record<string, unknown> {
  return {
    name: '显式过期模板',
    style: {
      entryId: 'OPUS-001',
      library: 'opus',
      kind: 'style',
      name: '过期合成风格',
      family: 'OPUS',
      note: '模板快照带过期授权信息',
    },
    cover: { source: 'source', label: '原库封面' },
    preview: { source: 'source', label: '原库样片' },
    authorization: expired('LIC-OLD-001'),
  }
}

export function clipBody(input: {
  title: string
  version: number
  authorization: GalleryAuthorizationView
}): Record<string, unknown> {
  return { title: input.title, version: input.version, authorization: input.authorization }
}
