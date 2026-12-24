import { expect, test } from 'vitest'
import { cycleEdges } from '../migration/cycles.mts'
test('只标记环上的跨模块边，不误伤同模块、单向、旁支和上游依赖', () => {
  const ring = [
    { from: 'books', to: 'shots' },
    { from: 'shots', to: 'media' },
    { from: 'media', to: 'books' },
  ]
  const branches = [
    { from: 'books', to: 'books' },
    { from: 'ui', to: 'shots' },
    { from: 'shots', to: 'encoder' },
    { from: 'ui', to: 'encoder' },
  ]
  expect(cycleEdges([...branches, ...ring])).toEqual(ring)
  expect(cycleEdges([...branches, ...ring.slice(1)])).toEqual([])
})
