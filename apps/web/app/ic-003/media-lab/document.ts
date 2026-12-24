import { portsForNodeType, type LabDocument, type LabMedia, type LabNode } from './model.ts'

export const FIXTURES = {
  video: '/ic-003/fixtures/cfr30-sample.webm',
  audio: '/ic-003/fixtures/pace-sample.wav',
  audioAlt: '/ic-003/fixtures/pace-alt.wav',
  image: '/ic-003/fixtures/mask-sample.png',
  imageAlt: '/ic-003/fixtures/mask-sample-2.png',
} as const

export const SYNTHETIC_VIDEO_REFERENCE = {
  assetId: 'ast_synth_video',
  referenceId: 'ref_synth_video',
  versionLinkId: 'alv_synth_video',
} as const

export const SYNTHETIC_AUDIO_REFERENCE = {
  assetId: 'ast_synth_audio',
  referenceId: 'ref_synth_audio',
  versionLinkId: 'alv_synth_audio',
} as const

export const SYNTHETIC_IMAGE_REFERENCE = {
  assetId: 'ast_synth_image',
  referenceId: 'ref_synth_image',
  versionLinkId: 'alv_synth_image',
} as const

function videoNode(): LabNode {
  return {
    id: 'video-1',
    type: 'video',
    title: 'cfr30-sample.webm',
    position: { x: 40, y: 40 },
    width: 340,
    height: 180,
    ports: portsForNodeType('video'),
    metadata: {
      status: 'success',
      mimeType: 'video/webm',
      bytes: 41193,
      durationSeconds: 2.008,
      fps: 30,
      storageKey: 'video:cfr30',
      assetReference: { ...SYNTHETIC_VIDEO_REFERENCE },
    },
  }
}

function audioNode(): LabNode {
  return {
    id: 'audio-1',
    type: 'audio',
    title: 'pace-sample.wav',
    position: { x: 40, y: 280 },
    width: 340,
    height: 140,
    ports: portsForNodeType('audio'),
    metadata: {
      status: 'success',
      mimeType: 'audio/wav',
      bytes: 102444,
      durationSeconds: 3.2,
      storageKey: 'audio:pace',
      assetReference: { ...SYNTHETIC_AUDIO_REFERENCE },
    },
  }
}

function imageNode(): LabNode {
  return {
    id: 'image-1',
    type: 'image',
    title: 'mask-sample.png',
    position: { x: 440, y: 40 },
    width: 340,
    height: 180,
    ports: portsForNodeType('image'),
    metadata: {
      status: 'success',
      mimeType: 'image/png',
      bytes: 949,
      naturalWidth: 200,
      naturalHeight: 120,
      storageKey: 'image:mask',
      assetReference: { ...SYNTHETIC_IMAGE_REFERENCE },
    },
  }
}

function textNode(): LabNode {
  return {
    id: 'text-1',
    type: 'text',
    title: '合成旁白提示',
    position: { x: 440, y: 280 },
    width: 280,
    height: 140,
    ports: portsForNodeType('text'),
    metadata: { status: 'success', content: '用合成音画验证端口与时间线', fontSize: 14 },
  }
}

function configNode(): LabNode {
  return {
    id: 'config-1',
    type: 'config',
    title: '合成输出配置',
    position: { x: 820, y: 160 },
    width: 260,
    height: 140,
    ports: portsForNodeType('config'),
    metadata: { status: 'idle', model: 'synthetic-local' },
  }
}

function initialMedia(): LabMedia[] {
  return [
    {
      storageKey: 'video:cfr30',
      path: 'ic-003/fixtures/cfr30-sample.webm',
      mimeType: 'video/webm',
      bytes: 41193,
    },
    {
      storageKey: 'audio:pace',
      path: 'ic-003/fixtures/pace-sample.wav',
      mimeType: 'audio/wav',
      bytes: 102444,
    },
    {
      storageKey: 'image:mask',
      path: 'ic-003/fixtures/mask-sample.png',
      mimeType: 'image/png',
      bytes: 949,
    },
  ]
}

export function initialLabDocument(): LabDocument {
  return {
    nodes: [videoNode(), audioNode(), imageNode(), textNode(), configNode()],
    edges: [],
    media: initialMedia(),
  }
}
