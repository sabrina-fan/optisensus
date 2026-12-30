import assert from 'node:assert/strict'
import type { SyntheticBatch } from '../src/index.mts'
import { expectedTableCounts, expectedTotal } from '../support/readback.mts'
import { originalCounts } from './pre-ic-prompt-counts.mts'

function total(counts: Record<string, number>) {
  return Object.values(counts).reduce((sum, n) => sum + n, 0)
}

const extraTables = {
  'business.canvas_node_orders': 1,
  'business.asset_catalog_entries': 1,
  'business.asset_catalog_publications': 1,
  'business.canvas_clipboard_snapshots': 1,
  'business.canvas_clipboard_pastes': 1,
  'business.generation_history': 1,
  'business.generation_history_events': 1,
  'business.project_create_intents': 1,
  'business.hypit_build_runs': 1,
  'business.hypit_media_runs': 1,
  'business.hypit_media_receipts': 1,
  'business.image_order_bindings': 1,
  'business.text_usage_orders': 1,
  'business.bundle_batches': 1,
  'business.bundle_entries': 1,
  'business.bundle_copies': 1,
}

export function assertFixtureCounts(actualCounts: Record<string, number>) {
  const previous = { ...actualCounts }
  for (const [table, count] of Object.entries(extraTables)) {
    assert.equal(previous[table], count, table)
    delete previous[table]
  }
  assert.equal(total(previous), 163)
  const { 'business.ic_system_prompts': prompts, ...existing } = previous
  assert.deepEqual(existing, originalCounts)
  assert.equal(total(existing), 162)
  assert.equal(prompts, 1)
}

export function assertBatchCounts(batch: SyntheticBatch) {
  const counts = { ...originalCounts, ...extraTables, 'business.ic_system_prompts': 1 }
  assert.deepEqual(expectedTableCounts(batch), counts)
  const beforeOrders = expectedTotal(batch) - counts['business.canvas_node_orders']
  const beforeCatalog =
    beforeOrders - counts['business.asset_catalog_entries'] - counts['business.asset_catalog_publications']
  const beforeClipboard =
    beforeCatalog - counts['business.canvas_clipboard_snapshots'] - counts['business.canvas_clipboard_pastes']
  const beforeHistory =
    beforeClipboard - counts['business.generation_history'] - counts['business.generation_history_events']
  const priorTotal = beforeHistory - counts['business.project_create_intents']
  const prior =
    priorTotal -
    total({
      text: counts['business.text_usage_orders'],
      runs: counts['business.hypit_media_runs'],
      receipts: counts['business.hypit_media_receipts'],
    })
  assert.equal(prior - counts['business.hypit_build_runs'], 167)
  assert.equal(prior, 168)
  assert.equal(priorTotal, 171)
  assert.equal(beforeHistory, 172)
  assert.equal(beforeClipboard, 174)
  assert.equal(beforeCatalog, 176)
  assert.equal(beforeOrders, 178)
  assert.equal(expectedTotal(batch), 179)
}
