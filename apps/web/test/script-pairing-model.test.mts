import assert from 'node:assert/strict'
import { test } from 'node:test'
import { removeScriptPairingScript, scriptPairingBasePath } from '../lib/script-pairing-client.ts'
import {
  draftStatusText,
  formatTime,
  isScriptFileName,
  isVideoFileName,
  needsManuscript,
  pairingStatusText,
  reasonLabel,
  reasonLabels,
} from '../lib/script-pairing-labels.ts'
import { parseBoardPayload } from '../lib/script-pairing-parsers.ts'
import type {
  ScriptDocumentView,
  ScriptPairingBoard,
  ScriptPairingVideoView,
} from '../lib/script-pairing-types.ts'
import { parseChoiceSelectValue } from '../app/workbench/[workbench]/projects/[projectId]/script-pairing/use-script-pairing-workspace.ts'

test('CY-004 移除指定文案失败时保留服务错误且不重复提交', async (t) => {
  const requests: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push(init.method + ' ' + url)
    return Response.json({ code: 'ROLE_FORBIDDEN' }, { status: 403 })
  })
  await assert.rejects(removeScriptPairingScript('/pair', 'a/b'), { code: 'ROLE_FORBIDDEN', status: 403 })
  assert.deepEqual(requests, ['POST /pair/scripts/a%2Fb/remove'])
})

function draftWord(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    index: 0,
    text: '今天',
    punctuation: '',
    simplifiedText: '今天',
    simplifiedPunctuation: '',
    normalizedText: '今天',
    beginMs: 0,
    endMs: 700,
    timingGap: false,
    timingReason: null,
    confidence: 0.99,
    reviewRequired: false,
    reviewReasons: [],
    ...overrides,
  }
}

function draftSentence(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    index: 0,
    text: '今天天氣很好，',
    simplifiedText: '今天天气很好，',
    normalizedText: '今天天气很好',
    beginMs: 0,
    endMs: 2400,
    timingGap: false,
    timingReason: null,
    words: [draftWord()],
    reviewRequired: false,
    reviewReasons: [],
    ...overrides,
  }
}

function draftPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    videoId: 'video-1',
    status: 'ready',
    transcriptionId: 'spc_sim_1',
    revision: 0,
    model: {
      purpose: 'speech.transcribe',
      profileKey: 'speech-a-basic',
      parameters: { language: 'zh', punctuation: true },
    },
    error: null,
    original: {
      schemaVersion: '1.0',
      text: '今天天氣很好，',
      simplifiedText: '今天天气很好，',
      normalizedText: '今天天气很好',
      sentences: [draftSentence()],
      timingGaps: [],
      sentenceCount: 1,
      wordCount: 1,
      gapCount: 0,
      repeatedLinesPreserved: true,
      reviewRequired: false,
      reviewReasons: [],
    },
    corrected: null,
    reviewRequired: false,
    reviewReasons: [],
    createdAt: '2026-12-24T10:00:00.000Z',
    updatedAt: '2026-12-24T10:00:05.000Z',
    ...overrides,
  }
}

function boardPayload() {
  return {
    status: 'ok',
    board: {
      videos: [
        {
          videoId: 'video-1',
          fileName: 'voice.mp4',
          stem: 'voice',
          assetId: 'asset-1',
          versionId: 'ver-1',
          sha256: 'a'.repeat(64),
          byteSize: 64,
          contentType: 'video/mp4',
          choice: 'auto',
          scriptId: null,
          pairing: {
            status: 'missing',
            scriptId: null,
            reason: 'no_same_stem_script',
            candidates: [],
          },
          manuscript: '合成手稿',
          draft: draftPayload(),
          createdAt: '2026-12-24T10:00:00.000Z',
          updatedAt: '2026-12-24T10:00:00.000Z',
        },
      ],
      scripts: [
        {
          scriptId: 'script-1',
          fileName: 'garden.txt',
          stem: 'garden',
          format: 'txt',
          content: '花园文案',
          sha256: 'b'.repeat(64),
          byteSize: 12,
          createdAt: '2026-12-24T10:00:00.000Z',
          updatedAt: '2026-12-24T10:00:00.000Z',
        },
      ],
      unmatchedScripts: [{ scriptId: 'script-1', fileName: 'garden.txt' }],
    },
  }
}

function boardOf(): ScriptPairingBoard {
  return parseBoardPayload(boardPayload())
}

function videoOf(board: ScriptPairingBoard): ScriptPairingVideoView {
  const video = board.videos[0]
  assert.ok(video)
  return video
}

function scriptOf(board: ScriptPairingBoard): ScriptDocumentView {
  const script = board.scripts[0]
  assert.ok(script)
  return script
}

test('原片配稿响应解析：接受带时间底稿与空标点字段', () => {
  const board = boardOf()
  const video = videoOf(board)
  assert.equal(video.fileName, 'voice.mp4')
  assert.equal(video.manuscript, '合成手稿')
  assert.equal(video.draft?.status, 'ready')
  assert.equal(video.draft?.original?.sentences[0]?.words[0]?.punctuation, '')
  assert.equal(video.draft?.original?.sentences[0]?.words[0]?.simplifiedPunctuation, '')
  assert.equal(scriptOf(board).format, 'txt')
  assert.deepEqual(board.unmatchedScripts, [{ scriptId: 'script-1', fileName: 'garden.txt' }])
})

test('原片配稿响应解析：拒绝畸形响应', () => {
  assert.throws(() => parseBoardPayload({ status: 'error' }), /原片配稿响应异常/u)
  const badChoice = boardPayload()
  const badBoard = badChoice.board
  if (badBoard.videos[0]) badBoard.videos[0].choice = 'overwrite'
  assert.throws(() => parseBoardPayload(badChoice), /原片配稿响应异常/u)
  const badDraft = boardPayload()
  const draftBoard = badDraft.board
  if (draftBoard.videos[0]) draftBoard.videos[0].draft.status = 'done'
  assert.throws(() => parseBoardPayload(badDraft), /原片配稿响应异常/u)
})

test('原片配稿标签：配对状态、缺稿判定、时间与缺口原因', () => {
  const script: ScriptDocumentView = {
    scriptId: 's2',
    fileName: 'garden.md',
    stem: 'garden',
    format: 'md',
    content: '# 文案',
    sha256: 'c'.repeat(64),
    byteSize: 5,
    createdAt: '2026-12-24T10:00:00.000Z',
    updatedAt: '2026-12-24T10:00:00.000Z',
  }
  const base = videoOf(boardOf())
  const missing = base
  assert.equal(needsManuscript(missing), true)
  assert.equal(pairingStatusText(missing, [script]), '未找到同名文案（缺稿）')
  const autoMatched: ScriptPairingVideoView = {
    ...base,
    pairing: { status: 'auto_matched', scriptId: 's2', reason: 'unique_match', candidates: [] },
  }
  assert.equal(needsManuscript(autoMatched), false)
  assert.equal(pairingStatusText(autoMatched, [script]), '自动配对：garden.md')
  const ambiguous: ScriptPairingVideoView = {
    ...base,
    pairing: {
      status: 'ambiguous',
      scriptId: null,
      reason: 'multiple_scripts',
      candidates: [
        { scriptId: 's1', fileName: 'garden.txt', stem: 'garden', format: 'txt' },
        { scriptId: 's2', fileName: 'garden.md', stem: 'garden', format: 'md' },
      ],
    },
  }
  assert.equal(pairingStatusText(ambiguous, [script]), '同名多份待选择：garden.txt、garden.md')
  const none: ScriptPairingVideoView = {
    ...base,
    choice: 'none',
    pairing: { status: 'none', scriptId: null, reason: 'manual_none', candidates: [] },
  }
  assert.equal(needsManuscript(none), true)
  assert.equal(pairingStatusText(none, []), '不使用文案')
  const selected: ScriptPairingVideoView = {
    ...base,
    choice: 'script',
    scriptId: 's2',
    pairing: { status: 'selected', scriptId: 's2', reason: 'selected_script', candidates: [] },
  }
  assert.equal(pairingStatusText(selected, [script]), '已选择：garden.md')
  assert.equal(isVideoFileName('a.MP4'), true)
  assert.equal(isVideoFileName('a.avi'), false)
  assert.equal(isScriptFileName('a.MD'), true)
  assert.equal(isScriptFileName('a.pdf'), false)
  assert.equal(formatTime(null), '缺失')
  assert.equal(formatTime(2400), '2400ms')
  assert.equal(reasonLabel('missing_word_timing'), '缺少词级时间（missing_word_timing）')
  assert.equal(reasonLabels(['missing_word_timing', 'missing_confidence']).length > 0, true)
  assert.equal(draftStatusText({ ...base.draft!, status: 'generating' }), '转写生成中，请刷新底稿。')
  assert.equal(draftStatusText({ ...base.draft!, status: 'failed' }), '转写失败，原片与手稿已保留。')
})

test('清空手稿或转写归一后为空仍能重开原片，非法类型继续拒绝', () => {
  const payload = boardPayload()
  const video = payload.board.videos[0]
  assert.ok(video)
  video.manuscript = ''
  assert.equal(videoOf(parseBoardPayload(payload)).manuscript, '')
  const empty = { text: '', simplifiedText: '', normalizedText: '' }
  video.draft = draftPayload({
    original: {
      ...videoOf(boardOf()).draft?.original,
      ...empty,
      sentences: [draftSentence({ ...empty, words: [draftWord(empty)] })],
    },
  })
  const original = videoOf(parseBoardPayload(payload)).draft?.original
  assert.equal(original?.text, '')
  assert.equal(original?.sentences[0]?.simplifiedText, '')
  assert.equal(original?.sentences[0]?.words[0]?.normalizedText, '')
  assert.throws(
    () =>
      parseBoardPayload({ ...payload, board: { ...payload.board, videos: [{ ...video, manuscript: 42 }] } }),
    /manuscript/,
  )
})

test('文案选择下拉值解析：自动、不使用与指定文案，非法值拒绝', () => {
  assert.deepEqual(parseChoiceSelectValue('auto'), { choice: 'auto' })
  assert.deepEqual(parseChoiceSelectValue('none'), { choice: 'none' })
  assert.deepEqual(parseChoiceSelectValue('script:abc'), { choice: 'script', scriptId: 'abc' })
  assert.equal(parseChoiceSelectValue('script:'), undefined)
  assert.equal(parseChoiceSelectValue('overwrite'), undefined)
})

test('CY-004 配稿路径分别编码空间和项目', () => {
  assert.equal(
    scriptPairingBasePath('w/1', 'p#2'),
    '/api/workbench/workspaces/w%2F1/workbenches/cy/projects/p%232/script-pairings',
  )
})
