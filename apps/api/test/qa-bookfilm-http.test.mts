import { readZipEntries } from './support/popost-fixtures.mts'
import { validateFreeFragmentBody } from '../src/books/creation.ts'
import { checkFilm } from './support/qa-bookfilm-decode.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PDFDocument, rgb } from 'pdf-lib'
import { startBookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import { importStudioBook, fetchBytes } from './support/book-studio-http-client.mts'
import {
  confirmationOf,
  creationDraftOf,
  type CreationDraft,
} from './support/book-studio-creation-evidence-assert.mts'
import {
  confirmCreation,
  createCreation,
  createDraftWithAudio,
  creationRunOf,
  creationResponseBody,
  creationBookOf,
  createFreePricingRule,
  seedFreeProfiles,
} from './support/book-studio-creation-http-support.mts'
import { queueFreeReplies } from './support/book-model-simulator.mts'
import { withEqualSpeech } from './support/qa-booktext-equal-speech.mts'
import { writeFile, mkdir } from 'node:fs/promises'

const dir = new URL('../../../.cache/qa71/', import.meta.url)
const code = `export const Creative = ({media,s,i,f,t,duration,prev,total,globalFrame,progress}) => {
  const ok = s.printedPage>0 && s.role==="page" && s.mediaType==="page" && s.at===(i===1?8:0) && s.hold===(i===1?30:63) && s.layout===(i===1?"prism":"paper") && progress===globalFrame/251 && globalFrame===i*63+f && total === 4 && duration === 63 && t === f/62 && (i === 0 ? !prev : prev && prev.role === "page");
  return <AbsoluteFill>{media}<div style={{position:"absolute",left:0,top:0,width:100,height:100,backgroundColor:ok ? (i===0?"#ff0000":"#00ff00"):"#000000"}}/></AbsoluteFill>;
};
export const CaptionArt = ({children,index,f,t,duration,layout,globalFrame,role,text}) => (
  <AbsoluteFill>{children}<div style={{position:"absolute",right:0,bottom:0,width:100,height:100,backgroundColor: text==="今天天气很好。" && role==="page" && globalFrame===index*126+f && duration===126 && t===f/125 && layout===(index===0?"plain":"prism") ? "#0000ff" : "#000000"}}/></AbsoluteFill>
);`
async function markedPdf() {
  const doc = await PDFDocument.load(studioPdf())
  for (const [i, page] of doc.getPages().entries()) {
    page.drawRectangle({ x: 0, y: 240, width: 600, height: 300, color: rgb(0, 0.65, 0.8) })
    page.drawRectangle({ x: 0, y: 240, width: 65, height: 300, color: rgb(((i + 1) * 30) / 255, 0.65, 0.8) })
    page.drawText(String(i + 1), { x: 280, y: 24, size: 24 })
    page.drawText('QA 71', { x: 90, y: 345, size: 128, color: rgb(1, 1, 1) })
  }
  return Buffer.from(await doc.save())
}
function reply() {
  const shots = [2, 0, 1].map((scene) => ({
    scene,
    style: scene === 1 ? 'partner' : 'home',
    role: 'page',
    caption: scene === 2 ? 'partner' : 'plain',
    at: scene === 1 ? 8 : 0,
    hold: scene === 1 ? 30 : 0,
  }))
  return JSON.stringify({
    name: '验页',
    concept: '分镜测试',
    partner: 'prism',
    heroBreak: 0,
    shots,
    beats: [],
    code,
  })
}

test('CY-012/015 书页自由成片按锁定时间轴回读镜头并保留真实页与原声', { timeout: 260000 }, async (t) => {
  const h = await startBookStudioApiHarness()
  t.after(() => h.stop())
  const { ctx } = h
  const group = await createSyntheticGroup(ctx, 'bookfilm', 'cy')
  seedFreeProfiles(h, group.namespace)
  await createFreePricingRule(ctx, group)
  const book = await importStudioBook(ctx, group, await markedPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const run = creationRunOf(
    creationResponseBody(
      await createCreation(ctx, group, book.id, draft.id, {
        mode: 'free',
        brief: '手写批注，辅助摄影取景器',
        profileKey: 'free-default',
      }),
    ),
  )
  queueFreeReplies(h.submissions, reply())
  const confirm = () => confirmCreation(ctx, group, book.id, run.id, confirmationOf(run))
  const response = await withEqualSpeech(h, confirm)
  assert.equal(response.status, 200, response.text.slice(0, 200))
  const replay = await confirm()
  const saved = creationDraftOf(creationBookOf(replay), draft.id)
  const result = creationRunOf(creationResponseBody(replay))
  assert.equal(saved.exports.length, 1)
  const entry = saved.exports.at(-1)!
  assert.deepEqual(result.render?.summary, entry.creation!.summary)
  assert.deepEqual(result.render?.rhythm, entry.creation!.rhythm)
  assert.equal(result.confirmation?.pageSequence, 'page page+ page+ page')
  assert.ok(entry.playbackUrl)
  const { bytes } = await fetchBytes(entry.playbackUrl)
  await mkdir(dir, { recursive: true })
  await writeFile(new URL('film.mp4', dir), bytes)
  assert.equal(entry.motionCheck.scenes, 4)
  assert.equal(entry.creation!.summary.scenes, 4)
  assert.deepEqual(
    entry.creation!.rhythm.map((c) => [c.fraction, c.durationSeconds]),
    [
      [0, 2.1],
      [0.25, 2.1],
      [0.5, 2.1],
      [0.75, 2.1],
    ],
  )
  await checkProject(saved)
})

async function checkProject(saved: CreationDraft) {
  const entry = saved.exports.at(-1)!
  assert.ok(entry.projectUrl)
  const archive = readZipEntries((await fetchBytes(entry.projectUrl)).bytes)
  const manifest = JSON.parse(archive.get('data.json')!.toString()) as { scenes: unknown }
  assert.deepEqual(manifest.scenes, saved.scenes)
  const pages = saved.scenes.map((s) => s.page)
  assert.equal(new Set(pages).size, 4)
  checkFilm(new URL('film.mp4', dir), pages)
  assert.deepEqual(
    saved.scenes.map(({ from, to }) => [from, to]),
    [
      [0, 63],
      [63, 126],
      [126, 189],
      [189, 252],
    ],
  )
}

test('CY-012 书页槽不授予地址、宿主或网络权限', () => {
  validateFreeFragmentBody(code)
  for (const bad of [
    '<img src="file:///tmp/qa.jpg"/>',
    '{fetch("https://invalid.test")}',
    '{process.env.TEST}',
    '<img src="data:image/jpeg;base64,AA=="/>',
  ]) {
    assert.throws(() => validateFreeFragmentBody(code.replace('{media}', bad + '{media}')), {
      code: 'BOOK_CREATION_AST_REJECTED',
    })
  }
})
