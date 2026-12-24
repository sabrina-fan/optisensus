import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calculateAlignment, createAlignmentContext } from '../app/ic-002/canvas-lab/alignment.ts'
import { initialCanvasLabDocument } from '../app/ic-002/canvas-lab/document.ts'
import { boundsFromPoints, getNodeBounds, nodesInBounds } from '../app/ic-002/canvas-lab/geometry.ts'
import {
  MINIMAP_HEIGHT,
  MINIMAP_WIDTH,
  createMinimapLayout,
  minimapClickViewport,
  minimapToWorld,
  minimapViewportRect,
  worldToMinimap,
} from '../app/ic-002/canvas-lab/minimap.ts'
import type { CanvasLabNode } from '../app/ic-002/canvas-lab/model.ts'
import {
  MAX_CANVAS_SCALE,
  MIN_CANVAS_SCALE,
  panViewport,
  resetCanvasViewport,
  screenToWorld,
  wheelZoomViewport,
  worldToScreen,
  zoomViewportAt,
} from '../app/ic-002/canvas-lab/viewport.ts'

function node(id: string, x: number, y: number, width = 100, height = 80): CanvasLabNode {
  return {
    id,
    type: 'text',
    title: id,
    position: { x, y },
    width,
    height,
    ports: [],
    metadata: {},
  }
}

test('初始示例画布包含 5 个节点和文本、音频节点', () => {
  const doc = initialCanvasLabDocument()
  assert.equal(doc.nodes.length, 5)
  assert.deepEqual(
    doc.nodes.map((item) => [item.id, item.type]),
    [
      ['text-1', 'text'],
      ['audio-1', 'audio'],
      ['image-1', 'image'],
      ['video-1', 'video'],
      ['config-1', 'config'],
    ],
  )
  assert.equal(doc.viewport.k, 1)
  assert.equal(doc.edges.length, 0)
  const text = doc.nodes.find((item) => item.id === 'text-1')
  assert.equal(text?.metadata.content, '第一行旁白\n第二行环境音描述')
})

test('视口坐标往返与缩放锚点保持不动', () => {
  const viewport = { x: 100, y: 50, k: 2 }
  const world = screenToWorld(viewport, { x: 300, y: 250 })
  assert.deepEqual(world, { x: 100, y: 100 })
  assert.deepEqual(worldToScreen(viewport, world), { x: 300, y: 250 })

  const anchor = { x: 300, y: 250 }
  const next = wheelZoomViewport(viewport, anchor, -100)
  assert.ok(Math.abs(next.k - 2.2) < 1e-9)
  const after = screenToWorld(next, anchor)
  assert.ok(Math.abs(after.x - world.x) < 1e-9)
  assert.ok(Math.abs(after.y - world.y) < 1e-9)

  assert.ok(Math.abs(wheelZoomViewport(viewport, anchor, -10000).k - MAX_CANVAS_SCALE) < 1e-9)
  assert.ok(Math.abs(wheelZoomViewport(viewport, anchor, 10000).k - MIN_CANVAS_SCALE) < 1e-9)
  assert.deepEqual(zoomViewportAt(viewport, anchor, 4), {
    x: anchor.x - (anchor.x - viewport.x) * 2,
    y: anchor.y - (anchor.y - viewport.y) * 2,
    k: 4,
  })
  assert.deepEqual(panViewport(viewport, { x: 10, y: -20 }), { x: 110, y: 30, k: 2 })
  assert.deepEqual(resetCanvasViewport(), { x: 0, y: 0, k: 1 })
})

test('框选按矩形相交计算节点', () => {
  const doc = initialCanvasLabDocument()
  const box = boundsFromPoints({ x: 20, y: 40 }, { x: 320, y: 360 })
  assert.deepEqual(nodesInBounds(doc.nodes, box), ['text-1', 'audio-1'])
  const touching = boundsFromPoints({ x: 300, y: 40 }, { x: 400, y: 100 })
  assert.deepEqual(nodesInBounds(doc.nodes, touching), [])
  const edge = boundsFromPoints({ x: 299, y: 40 }, { x: 400, y: 100 })
  assert.deepEqual(nodesInBounds(doc.nodes, edge), ['text-1'])
  assert.deepEqual(getNodeBounds(doc.nodes.slice(0, 2)), {
    left: 40,
    top: 60,
    right: 300,
    bottom: 340,
  })
})

test('拖动吸附支持左中右与上中下对齐并给出参考线', () => {
  const moving = node('moving', 100, 100)
  const target = node('target', 300, 500, 200, 100)
  const context = createAlignmentContext([moving, target], new Set(['moving']))
  assert.ok(context)
  const snappedX = calculateAlignment(context, { x: 196, y: 0 }, 7)
  assert.deepEqual(snappedX.offset, { x: 200, y: 0 })
  assert.equal(snappedX.guides.vertical, 300)
  assert.equal(snappedX.guides.horizontal, undefined)

  const snappedY = calculateAlignment(context, { x: 0, y: 410 }, 7)
  assert.deepEqual(snappedY.offset, { x: 0, y: 410 })
  assert.equal(snappedY.guides.horizontal, 550)
  assert.equal(snappedY.guides.vertical, undefined)

  const outside = calculateAlignment(context, { x: 193, y: 0 }, 7)
  assert.deepEqual(outside.offset, { x: 193, y: 0 })
  assert.deepEqual(outside.guides, {})
  assert.equal(calculateAlignment(null, { x: 5, y: 6 }, 7).guides.vertical, undefined)
})

test('小地图按节点范围缩放并可点击居中视口', () => {
  const doc = initialCanvasLabDocument()
  const layout = createMinimapLayout(doc.nodes)
  assert.ok(layout.bounds.left <= 40 - 499)
  const point = { x: 200, y: 240 }
  const mapPoint = worldToMinimap(layout, point)
  assert.ok(mapPoint.x >= 0 && mapPoint.x <= MINIMAP_WIDTH)
  assert.ok(mapPoint.y >= 0 && mapPoint.y <= MINIMAP_HEIGHT)
  const back = minimapToWorld(layout, mapPoint)
  assert.ok(Math.abs(back.x - point.x) < 1e-9)
  assert.ok(Math.abs(back.y - point.y) < 1e-9)

  const rect = minimapViewportRect(layout, doc.viewport, { width: 1000, height: 600 })
  assert.ok(rect.width >= 4 && rect.height >= 4)
  const next = minimapClickViewport(layout, mapPoint, { width: 1000, height: 600 }, 2)
  assert.equal(next.k, 2)
  const center = screenToWorld(next, { x: 500, y: 300 })
  assert.ok(Math.abs(center.x - point.x) < 1e-9)
  assert.ok(Math.abs(center.y - point.y) < 1e-9)

  const empty = createMinimapLayout([])
  assert.equal(empty.bounds.left, -500)
  assert.equal(empty.scale, 0.16)
})
