import type { AssetKind } from './model.ts'

export type FixtureModel = {
  key: string
  kind: AssetKind
  label: string
  path: string
  mimeType: 'model/obj' | 'model/gltf-binary'
  bytes: number
  sha256: string
  color: string
}

export const LEGACY_FIXTURE: FixtureModel = {
  key: 'mannequin',
  kind: 'character',
  label: '合成角色',
  path: '/ic-005/fixtures/mannequin-synth.obj',
  mimeType: 'model/obj',
  bytes: 9709,
  sha256: '472f0c802861c3b884fed9ebcefbc230bad98dc2fdaa36e331420a69c534ae29',
  color: '#5b9cf6',
}

export const MANNEQUIN_FIXTURE: FixtureModel = {
  key: 'mannequin-glb',
  kind: 'character',
  label: '合成角色',
  path: '/ic-005/models/director-mannequin-original.glb',
  mimeType: 'model/gltf-binary',
  bytes: 78716,
  sha256: '0ec35f74936a421e6338521f32b1d8a46e18c3d4404c52d4fd782140883521f9',
  color: '#5b9cf6',
}

export const PROP_FIXTURE: FixtureModel = {
  key: 'prop',
  kind: 'model',
  label: '合成道具',
  path: '/ic-005/fixtures/prop-synth.obj',
  mimeType: 'model/obj',
  bytes: 3764,
  sha256: 'd3767969684d3334e3631c15ac74c72e62342439c5fa063c0c8136def5bb91d2',
  color: '#f4b860',
}

export const BROKEN_FIXTURE: FixtureModel = {
  key: 'broken',
  kind: 'model',
  label: '损坏样例',
  path: '/ic-005/fixtures/broken-synth.obj',
  mimeType: 'model/obj',
  bytes: 96,
  sha256: 'f55befe562ec8948fe66809e35856275f3091e81886172d62954b1bdb42d787f',
  color: '#f07167',
}
