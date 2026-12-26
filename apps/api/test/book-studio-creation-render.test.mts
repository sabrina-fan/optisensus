import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import type { FreeSandboxInput } from '../src/render/free-sandbox.ts'
import { syntheticSpeechWav } from './support/book-studio-fixture.mts'
import { chromiumPathForTests } from './support/hypit-fixtures.mts'

process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'

type RenderFreeSandbox = (
  input: FreeSandboxInput,
  options?: { scratchRoot?: string; timeoutMs?: number },
) => Promise<unknown>

const rendererUrl = new URL('../dist/render/free-sandbox.js', import.meta.url).href
const { renderFreeSandbox } = (await import(rendererUrl)) as {
  renderFreeSandbox: RenderFreeSandbox
}

const VALID_SOURCE = `import React from 'react';
import {AbsoluteFill, Easing, interpolate, spring} from 'remotion';
export const Creative = ({ media, f }) => {
  const progress = interpolate(Number(f), [0, 30], [0, 1]);
  return (
    <AbsoluteFill style={{ backgroundColor: "#f3f0e8", color: "#183c32" }}>
      <div style={{ fontSize: "64px" }}>{String(Math.round(progress * 100))}</div>
      {media}
    </AbsoluteFill>
  );
};
export const CaptionArt = ({ children, t }) => (
  <AbsoluteFill style={{ backgroundColor: "#183c32", color: "#f3f0e8" }}>
    {children}
    <div style={{ fontSize: "38px" }}>{String(Math.round(t))}</div>
  </AbsoluteFill>
);`

function freeInput(): FreeSandboxInput {
  return {
    title: '超时清理测试',
    concept: '验证硬超时后清理临时目录且不留下可发布文件',
    source: VALID_SOURCE,
    captions: [{ from: 0, to: 30, text: '合成字幕' }],
    frames: 30,
    fps: 30,
    width: 1080,
    height: 1920,
    audio: syntheticSpeechWav(1),
    audioContentType: 'audio/wav',
    audioFileName: 'cy012-timeout.wav',
  }
}

async function expectTimeout(timeoutMs: number): Promise<void> {
  const scratchRoot = await mkdtemp(join(tmpdir(), 'cy012-free-timeout-'))
  try {
    await assert.rejects(renderFreeSandbox(freeInput(), { scratchRoot, timeoutMs }), (error: unknown) => {
      assert.ok(error instanceof Error)
      const coded = error as Error & { code?: string }
      assert.equal(coded.code, 'BOOK_CREATION_TIMEOUT')
      assert.match(coded.message, /超时/u)
      return true
    })
    assert.deepEqual(await readdir(scratchRoot), [])
  } finally {
    await rm(scratchRoot, { recursive: true, force: true })
  }
}

test('CY-012 自由创作沙箱硬超时：清理临时目录且不返回可发布文件', { timeout: 60000 }, async () => {
  const previous = process.env.HYPIT_CHROMIUM_PATH
  process.env.HYPIT_CHROMIUM_PATH = chromiumPathForTests()
  try {
    await expectTimeout(1)
    await expectTimeout(150)
  } finally {
    if (previous === undefined) delete process.env.HYPIT_CHROMIUM_PATH
    else process.env.HYPIT_CHROMIUM_PATH = previous
  }
})
