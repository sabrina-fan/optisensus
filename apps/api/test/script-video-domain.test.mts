import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DEFAULT_SHOOTING_REQUIREMENTS,
  FALLBACK_SHOOTING_REQUIREMENTS,
  buildScriptGraph,
  parseScriptText,
  scriptsTextOfRows,
} from '../src/script-video/index.ts'
import { SCRIPT_VIDEO_EXAMPLES, exampleDetailView } from '../src/script-video/examples.ts'

const TWO_ROWS = `竖屏 8 秒
场景：清晨餐桌
橘猫蹲在窗边等早餐。
旁白：挑食的小家伙，今天试试新粮。

---

横屏 12 秒
场景：傍晚公园
小狗叼着牵引绳转圈。
主人：走，我们去散步。`

test('解析分条、横竖屏、时长、标题、口播字数与提示', () => {
  const rows = parseScriptText(TWO_ROWS)
  assert.equal(rows.length, 2)
  assert.equal(rows[0]!.ratio, '9:16')
  assert.equal(rows[0]!.seconds, 8)
  assert.equal(rows[0]!.title, '清晨餐桌')
  assert.equal(rows[0]!.warning, null)
  assert.equal(rows[1]!.ratio, '16:9')
  assert.equal(rows[1]!.seconds, 12)
  assert.equal(rows[1]!.title, '傍晚公园')
  assert.ok(rows[0]!.spoken > 0)
  assert.equal(rows[0]!.secondsValid, true)
})

test('文案标题行分段、无时长默认值、越界时长与对白过长提示', () => {
  const rows = parseScriptText(`文案一：
开场直接进入动作。
主人：今天吃这个。
脚本二
时长：40 秒
主人：这一句对白非常非常长，长到十二秒根本说不完，需要提示核对时长。
---`)
  assert.equal(rows.length, 2)
  assert.equal(rows[0]!.title, '开场直接进入动作。')
  assert.ok(rows[0]!.seconds >= 15 && rows[0]!.seconds <= 30)
  assert.equal(rows[1]!.seconds, 40)
  assert.equal(rows[1]!.secondsValid, false)
  assert.equal(rows[1]!.warning, '请填写 4 到 30 之间的整数秒数。')
  const longRow = parseScriptText('竖屏 4 秒\n主人：' + '好'.repeat(30))[0]!
  assert.equal(longRow.warning, '这条对白较长，请核对时长。')
})

test('两条文案关闭 AI 与自动生成生成 6 节点 4 连线', () => {
  const rows = parseScriptText(TWO_ROWS)
  const graph = buildScriptGraph({
    rows,
    settings: {
      shootingRequirements: DEFAULT_SHOOTING_REQUIREMENTS,
      aiStoryboard: false,
      autoGenerate: false,
      storyboardProfileKey: null,
      videoProfileKey: null,
      videoQuality: '720p',
      videoGenerateAudio: true,
      videoWorkflowRef: null,
    },
  })
  const fallbackGraph = buildScriptGraph({
    rows,
    settings: {
      shootingRequirements: '',
      aiStoryboard: false,
      autoGenerate: false,
      storyboardProfileKey: null,
      videoProfileKey: null,
      videoQuality: '720p',
      videoGenerateAudio: true,
      videoWorkflowRef: null,
    },
  })
  assert.equal(fallbackGraph.nodes[1]!.content, FALLBACK_SHOOTING_REQUIREMENTS)
  assert.equal(graph.nodeCount, 6)
  assert.equal(graph.edgeCount, 4)
  assert.equal(graph.canCreate, true)
  assert.equal(graph.nodes[0]!.title, '01  原文案 · 清晨餐桌')
  assert.equal(graph.nodes[1]!.title, '01  拍摄提示词')
  assert.equal(graph.nodes[1]!.content, DEFAULT_SHOOTING_REQUIREMENTS)
  assert.equal(graph.nodes[2]!.title, '01  竖屏 · 8 秒')
  assert.equal(graph.nodes[3]!.title, '02  原文案 · 傍晚公园')
  assert.equal(graph.nodes[5]!.title, '02  横屏 · 12 秒')
  const videoMeta = graph.nodes[2]!.metadata as Record<string, unknown>
  assert.equal(videoMeta.scriptTemplate, true)
  assert.equal(videoMeta.seconds, '8')
  assert.equal(videoMeta.size, '720x1280')
  assert.equal(videoMeta.workflowRef, null)
  assert.deepEqual(
    graph.edges.map((edge) => [edge.from, edge.to, edge.referenceOrder]),
    [
      ['node-01-source', 'node-01-video', 0],
      ['node-01-prompt', 'node-01-video', 1],
      ['node-02-source', 'node-02-video', 0],
      ['node-02-prompt', 'node-02-video', 1],
    ],
  )
})

test('四条随包示例预览为 12 节点 8 连线且原文案可往返', () => {
  assert.equal(SCRIPT_VIDEO_EXAMPLES.length, 1)
  const detail = exampleDetailView(SCRIPT_VIDEO_EXAMPLES[0]!.exampleId)
  assert.ok(detail)
  assert.equal(detail.title, '宠物带货四则 · 新稿')
  assert.equal(detail.preview.nodeCount, 12)
  assert.equal(detail.preview.edgeCount, 8)
  const reparsed = parseScriptText(scriptsTextOfRows(detail.rows))
  assert.deepEqual(
    reparsed.map((row) => [row.title, row.ratio, row.seconds]),
    detail.rows.map((row) => [row.title, row.ratio, row.seconds]),
  )
})

test('AI 分镜提示词图结构为原文案到分镜到视频', () => {
  const rows = parseScriptText('竖屏 8 秒\n场景：窗边\n橘猫等早餐。')
  const graph = buildScriptGraph({
    rows,
    settings: {
      shootingRequirements: '固定机位，中文同期声。',
      aiStoryboard: true,
      autoGenerate: false,
      storyboardProfileKey: null,
      videoProfileKey: null,
      videoQuality: '720p',
      videoGenerateAudio: true,
      videoWorkflowRef: null,
    },
  })
  assert.equal(graph.nodeCount, 3)
  assert.equal(graph.edgeCount, 2)
  assert.equal(graph.nodes[1]!.title, '01  AI 分镜提示词')
  assert.deepEqual(
    graph.edges.map((edge) => [edge.from, edge.to]),
    [
      ['node-01-source', 'node-01-prompt'],
      ['node-01-prompt', 'node-01-video'],
    ],
  )
})
