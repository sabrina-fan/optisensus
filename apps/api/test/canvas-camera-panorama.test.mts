import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  CanvasError,
  createCanvasExportPackage,
  parseCanvasDocument,
  parseCanvasPackage,
} from '../src/canvas/index.ts'
import type {
  CanvasErrorCode,
  CanvasExportPackageInput,
  CanvasJson,
  CanvasNode,
} from '../src/canvas/index.ts'
import {
  cameraPanoramaDocument,
  nodeMetadata,
  panoramaCameraControl,
  panoramaMediaDigests,
  panoramaView,
  rawCameraPanoramaDocument,
} from './support/canvas-camera-panorama-fixture.mts'

type Raw = Record<string, unknown>

function documentError(error: unknown): boolean {
  return error instanceof CanvasError && error.code === 'INVALID_CANVAS_DOCUMENT'
}

function expectInvalid(mutate: (doc: Raw) => void): void {
  const doc = rawCameraPanoramaDocument()
  mutate(doc)
  assert.throws(() => parseCanvasDocument(doc), documentError)
}

function expectCode(run: () => unknown, code: CanvasErrorCode): void {
  assert.throws(run, (error: unknown) => error instanceof CanvasError && error.code === code)
}

function packageInput(): CanvasExportPackageInput {
  return {
    exportedAt: '2026-12-24T00:00:00.000Z',
    projects: [
      {
        id: 'prj_004',
        name: 'IC-004 全景视角',
        version: 1,
        status: 'active',
        createdAt: '2026-12-24T00:00:00.000Z',
        updatedAt: '2026-12-24T00:00:00.000Z',
        deletedAt: null,
        document: cameraPanoramaDocument(),
      },
    ],
  }
}

function assertPanoramaNode(node: CanvasNode | undefined): void {
  assert.equal(node?.metadata.storageKey, 'image:grid')
  assert.deepEqual(node?.metadata.panoramaView, panoramaView)
  assert.deepEqual(node?.metadata.cameraControl, panoramaCameraControl)
}

function assertPackageRoundtrip(): void {
  const original = cameraPanoramaDocument()
  const parsed = parseCanvasDocument(JSON.parse(JSON.stringify(original)) as unknown)
  assert.deepEqual(parsed, original)
  assertPanoramaNode(parsed.nodes.find((node) => node.id === 'panorama-1'))

  const pkg = createCanvasExportPackage(packageInput())
  const exported = pkg.projects[0]?.project.nodes.find((node) => node.id === 'panorama-1')
  assertPanoramaNode(exported)

  const json = JSON.parse(JSON.stringify(pkg)) as unknown
  const imported = parseCanvasPackage(json, { mediaDigests: panoramaMediaDigests })
  assert.equal(imported.length, 1)
  assert.deepEqual(imported[0]?.document, original)
  assertPanoramaNode(imported[0]?.document.nodes.find((node) => node.id === 'panorama-1'))
}

test('摄像机与全景视角文档通过校验并随导出包往返同一图源', () => {
  assertPackageRoundtrip()
  const invalidInput = packageInput()
  invalidInput.projects[0]!.document.nodes[0]!.metadata.panoramaView = {
    yaw: 181,
    pitch: 0,
    fov: 60,
  }
  expectCode(() => createCanvasExportPackage(invalidInput), 'INVALID_CANVAS_DOCUMENT')
})

test('非法摄像机参数被拒绝且不会改写有效文档', () => {
  const original = rawCameraPanoramaDocument()
  const snapshot = JSON.parse(JSON.stringify(original)) as unknown
  const mutations: ((control: Raw) => void)[] = [
    (control) => {
      control.enabled = 'yes'
    },
    (control) => {
      control.camera = 'unknown_camera'
    },
    (control) => {
      control.lens = 'unknown_lens'
    },
    (control) => {
      control.focalLength = 55
    },
    (control) => {
      control.focalLength = Number.NaN
    },
    (control) => {
      control.aperture = 3.5
    },
    (control) => {
      delete control.aperture
    },
    (control) => {
      control.extra = true
    },
    (control) => {
      control.aperture = '5.6'
    },
  ]
  for (const mutate of mutations) {
    expectInvalid((doc) => {
      const control = nodeMetadata(doc, 'image-1').cameraControl as Raw
      mutate(control)
    })
  }
  const cameraNotObject = rawCameraPanoramaDocument()
  nodeMetadata(cameraNotObject, 'panorama-1').cameraControl = 'f/5.6'
  assert.throws(() => parseCanvasDocument(cameraNotObject), documentError)
  assert.deepEqual(original, snapshot)
  assert.deepEqual(parseCanvasDocument(original), cameraPanoramaDocument())
})

const MISSING = Symbol('missing')

const invalidViewFields: readonly (readonly [string, unknown])[] = [
  ['yaw', 181],
  ['yaw', -181],
  ['yaw', Number.NaN],
  ['yaw', '30'],
  ['pitch', 91],
  ['pitch', -91],
  ['fov', 24],
  ['fov', 111],
  ['fov', MISSING],
  ['extra', 1],
]

function applyField(target: Raw, key: string, value: unknown): void {
  if (value === MISSING) {
    delete target[key]
    return
  }
  target[key] = value
}

function expectViewFieldInvalid(key: string, value: unknown): void {
  expectInvalid((doc) => {
    applyField(nodeMetadata(doc, 'panorama-1').panoramaView as Raw, key, value)
  })
}

function assertBoundaryView(view: CanvasJson): void {
  const boundary = rawCameraPanoramaDocument()
  const metadata = nodeMetadata(boundary, 'panorama-1')
  metadata.panoramaProjection = 'equirectangular'
  metadata.panoramaView = view
  const parsed = parseCanvasDocument(boundary)
  assert.deepEqual(parsed.nodes[0]?.metadata.panoramaView, view)
}

function assertInvalidViewStructures(): void {
  expectInvalid((doc) => {
    nodeMetadata(doc, 'panorama-1').panoramaView = [0, 0, 60]
  })
  expectInvalid((doc) => {
    nodeMetadata(doc, 'panorama-1').panoramaProjection = 'cylindrical'
  })
  expectInvalid((doc) => {
    nodeMetadata(doc, 'image-1').panoramaView = { yaw: 0, pitch: 0, fov: 60 }
  })
  expectInvalid((doc) => {
    nodeMetadata(doc, 'image-1').panoramaProjection = 'equirectangular'
  })
}

test('非法全景视角参数与错误投影被拒绝，保持原记录有效', () => {
  const original = rawCameraPanoramaDocument()
  const snapshot = JSON.parse(JSON.stringify(original)) as unknown
  for (const [key, value] of invalidViewFields) {
    expectViewFieldInvalid(key, value)
  }
  assertInvalidViewStructures()
  assertBoundaryView({ yaw: -180, pitch: 90, fov: 25 })
  assertBoundaryView({ yaw: 180, pitch: -90, fov: 110 })
  assert.deepEqual(original, snapshot)
})
