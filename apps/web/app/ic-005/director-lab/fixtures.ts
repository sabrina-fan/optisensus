import { defaultRig } from './ue-controls.ts'
import type { AssetKind } from './model.ts'
import { UE_BUNDLE_MODEL } from '../../../lib/ue-bundle-model.ts'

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

export const UE_ACTOR: FixtureModel = {
  key: 'ue-v1',
  kind: 'character',
  label: 'UE 人偶',
  path: defaultRig,
  mimeType: UE_BUNDLE_MODEL.mimeType,
  bytes: UE_BUNDLE_MODEL.bytes,
  sha256: UE_BUNDLE_MODEL.sha256,
  color: '#4f8ef7',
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
