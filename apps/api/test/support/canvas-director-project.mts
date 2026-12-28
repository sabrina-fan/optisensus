import type { CanvasDirectorProject } from '../../src/canvas/index.ts'
function digest(digit: string): string {
  return digit.repeat(64)
}

function directorAssets(): CanvasDirectorProject['assets'] {
  return [
    {
      id: 'asset_mannequin',
      kind: 'character',
      name: '合成角色',
      version: 1,
      source: 'fixture',
      sourceRef: '/ic-005/fixtures/mannequin-synth.obj',
      storageKey: 'director:model:mannequin',
      mimeType: 'model/obj',
      bytes: 1024,
      sha256: digest('5'),
      color: '#4f8ef7',
    },
    {
      id: 'asset_prop',
      kind: 'model',
      name: '合成道具',
      version: 2,
      source: 'local',
      mimeType: 'model/obj',
      bytes: 2048,
    },
  ]
}

function directorObjects(): CanvasDirectorProject['objects'] {
  return [
    {
      id: 'char_1',
      assetId: 'asset_mannequin',
      name: '角色 1',
      visible: true,
      transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      color: '#4f8ef7',
    },
    {
      id: 'prop_1',
      assetId: 'asset_prop',
      name: '道具 1',
      visible: false,
      transform: { position: [1.5, 0, -0.5], rotation: [0, 30, 0], scale: [1, 1, 1] },
    },
  ]
}

function directorCameras(): CanvasDirectorProject['cameras'] {
  return [
    {
      id: 'cam_1',
      name: '机位 1',
      fov: 45,
      transform: { position: [0, 1.6, 5.5], rotation: [-5, 0, 0] },
      aspectRatio: '16:9',
    },
    {
      id: 'cam_2',
      name: '机位 2',
      fov: 50,
      transform: { position: [2.4, 1.7, 4.8], rotation: [-6, 24, 0] },
      aspectRatio: '4:3',
    },
    {
      id: 'cam_3',
      name: '机位 3',
      fov: 35,
      transform: { position: [-1.8, 2.1, 6.2], rotation: [-8, 16, 0] },
      aspectRatio: '16:9',
    },
  ]
}

export function directorProject(): CanvasDirectorProject {
  return {
    schema: 'optisensus.director/1',
    version: 1,
    revision: 4,
    scene: { backgroundColor: '#101827', groundHeight: 0, showGrid: true },
    assets: directorAssets(),
    objects: directorObjects(),
    cameras: directorCameras(),
    activeCameraId: 'cam_3',
  }
}
