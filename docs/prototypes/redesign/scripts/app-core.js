/* 普通脚本按 index.html 顺序共享绑定，入口初始化前移除全局引用。 */
window.OptisensusCanvas = {}

;(function (app) {
  'use strict'

  const $ = (sel, root = document) => root.querySelector(sel)
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel))
  const ART = window.OptisensusArt || { dune: '' }
  const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
  const MOD = IS_MAC ? '⌘' : 'Ctrl+'
  const DEFAULT_HINT = '拖动标题移动节点 · 滚轮缩放'
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

  /* ─────────────── 基础工具 ─────────────── */

  const esc = (v) =>
    String(v ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v))
  const clone = (v) => JSON.parse(JSON.stringify(v))
  const ico = (id, cls = 'ico') => `<svg class="${cls}" aria-hidden="true"><use href="#${id}"/></svg>`
  const pad2 = (n) => String(Math.floor(n)).padStart(2, '0')
  const formatDuration = (sec) => {
    const s = Math.max(0, Number(sec) || 0)
    return `${pad2(s / 60)}:${pad2(s % 60)}`
  }

  function downloadBlob(filename, data, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.rel = 'noopener'
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 4000)
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('图片无法解码'))
      img.src = src
    })
  }

  /* ─────────────── 分类与节点种类 ─────────────── */

  const CATEGORIES = {
    text: { label: '文字', icon: 'i-text' },
    image: { label: '图片', icon: 'i-image' },
    video: { label: '视频', icon: 'i-video' },
    audio: { label: '音频', icon: 'i-audio' },
    edit: { label: '剪辑', icon: 'i-edit' },
    out: { label: '交付', icon: 'i-out' },
  }

  const KINDS = {
    text: { label: '文本', category: 'text', icon: 'i-text' },
    image: { label: '图片', category: 'image', icon: 'i-image' },
    video: { label: '视频', category: 'video', icon: 'i-video' },
    audio: { label: '音频', category: 'audio', icon: 'i-audio' },
    panorama: { label: '全景图', category: 'image', icon: 'i-panorama' },
    director: { label: '导演台', category: 'edit', icon: 'i-clapper' },
    config: { label: '生成配置', category: 'text', icon: 'i-config' },
    edit: { label: '剪辑', category: 'edit', icon: 'i-edit' },
    out: { label: '交付', category: 'out', icon: 'i-out' },
  }

  const CREATE_ORDER = ['text', 'image', 'video', 'audio', 'panorama', 'director', 'config']

  function defaultsFor(kind) {
    switch (kind) {
      case 'text':
        return { text: '' }
      case 'image':
        return { src: '', prompt: '', art: false }
      case 'video':
        return { src: '', prompt: '', shot: false, motion: '缓慢推进', motionDur: 5, playing: false }
      case 'audio':
        return { src: '', prompt: '', file: '', duration: 0, art: false }
      case 'panorama':
        return { src: '', prompt: '', pan: 50 }
      case 'director':
        return {}
      case 'config':
        return { settings: ['16:9', '2K'] }
      default:
        return {}
    }
  }

  /* ─────────────── 示例数据 ─────────────── */

  function sampleInputs() {
    return [
      {
        id: 1,
        kind: 'text',
        name: '镜头脚本',
        text: '日光沿着沙脊滑落。镜头缓慢推近，旅人的长影消失在远处的风里。',
        meta: '慢推　·　远景　·　自然光',
        x: 0,
        y: 40,
        w: 300,
      },
      {
        id: 2,
        kind: 'image',
        name: '场景参考',
        art: true,
        caption: '日暮 · 沙海',
        swatch: ['#25201c', '#945333', '#d79864', '#eed7ad'],
        x: 0,
        y: 318,
        w: 300,
      },
    ]
  }

  function sampleTimeline() {
    return [
      {
        id: 3,
        kind: 'video',
        name: '镜头预览',
        shot: true,
        clip: '沙丘之上　/　01',
        motion: '缓慢推进',
        motionDur: 5,
        playing: false,
        x: 390,
        y: 0,
        w: 436,
      },
      {
        id: 4,
        kind: 'audio',
        name: '环境声',
        art: true,
        file: '风过沙丘.wav',
        duration: 5,
        seed: 3,
        x: 390,
        y: 432,
        w: 436,
      },
      {
        id: 5,
        kind: 'edit',
        name: '时间轴',
        meta: '画面 + 声音',
        duration: 5,
        x: 906,
        y: 118,
        w: 300,
      },
      {
        id: 6,
        kind: 'out',
        name: '成片输出',
        file: '沙丘之上.mp4',
        meta: '1080p　·　25 fps',
        x: 906,
        y: 438,
        w: 300,
      },
    ]
  }
  function sampleBoardObject() {
    return {
      id: 'b1',
      name: '沙丘之上',
      tag: '示例',
      nodes: [...sampleInputs(), ...sampleTimeline()],
      edges: [
        [1, 3],
        [2, 3],
        [3, 5],
        [4, 5],
        [5, 6],
      ],
      selection: [3],
      view: { x: 0, y: 0, zoom: 1 },
      nextId: 7,
      nextGroup: 1,
      history: [],
      future: [],
    }
  }

  const BUILTIN_ASSETS = [
    { name: '暮色沙丘', folder: '风光', kind: 'image', src: '', art: true, pos: '50% 50%', filter: 'none' },
    {
      name: '晚霞',
      folder: '风光',
      kind: 'image',
      src: '',
      art: true,
      pos: '82% 30%',
      filter: 'hue-rotate(-24deg) saturate(1.05)',
    },
    {
      name: '山脊',
      folder: '风光',
      kind: 'image',
      src: '',
      art: true,
      pos: '18% 72%',
      filter: 'sepia(.22) contrast(1.05)',
    },
  ]

  const PROMPTS = [
    { name: '电影逆光', folder: '风光', body: '旅人沿山脊向前，柔和逆光。' },
    { name: '复古胶片', folder: '风光', body: '暮色沙丘，暖调胶片颗粒。' },
    { name: '黑白纪实', folder: '风光', body: '风蚀沙纹特写，黑白高反差。' },
  ]

  /* ─────────────── 状态 ─────────────── */

  const state = {
    theme: 'light',
    drag: null,
    tipTarget: null,
    uploadTarget: null,
    boards: [],
    activeId: null,
    nodeEls: new Map(),
    filter: '',
    boxMode: false,
    linkMode: false,
    pendingSource: null,
    clipboard: null,
    minimap: false,
    space: false,
    grant: [false, false, false],
    assets: [],
    assetFolder: '全部',
    leftOpen: false,
    leftTab: 'elements',
    libraryOpen: false,
    inspector: null,
    menu: null,
    assistant: { step: 1, draft: null, flags: { addPic: true, addVid: true }, created: null, prev: null },
  }

  const board = () => state.boards.find((b) => b.id === state.activeId) || null
  const findNode = (id) => {
    const b = board()
    return b ? b.nodes.find((n) => n.id === Number(id)) || null : null
  }

  /* ─────────────── DOM 引用 ─────────────── */

  const htmlEl = document.documentElement
  const surfaceEl = $('#surface')
  const stageEl = $('#stage')
  const popupEl = $('#popup')
  const dialogEl = $('#dialog')
  const leftPanelEl = $('#leftPanel')
  const panelBodyEl = $('#panelBody')
  const leftResizeEl = $('#leftResize')
  const inspectorEl = $('#inspector')
  const inspBodyEl = $('#inspBody')
  const inspTitleEl = $('#inspTitle')
  const inspIconEl = $('#inspIcon')
  const libraryEl = $('#library')
  const boardGridEl = $('#boardGrid')
  const miniCanvas = $('#mini')
  const undoAssistantBtn = $('#undoAssistantBtn')

  Object.assign(app, {
    $,
    state,
    htmlEl,
    reducedMotion,
    DEFAULT_HINT,
    esc,
    clamp,
    clone,
    board,
    stageEl,
    surfaceEl,
    leftPanelEl,
    inspectorEl,
    ico,
    ART,
    KINDS,
    formatDuration,
    $$,
    findNode,
    undoAssistantBtn,
    miniCanvas,
    inspTitleEl,
    inspIconEl,
    inspBodyEl,
    loadImage,
    panelBodyEl,
    CREATE_ORDER,
    PROMPTS,
    leftResizeEl,
    libraryEl,
    boardGridEl,
    defaultsFor,
    popupEl,
    MOD,
    dialogEl,
    downloadBlob,
    CATEGORIES,
    BUILTIN_ASSETS,
    sampleBoardObject,
  })
})(window.OptisensusCanvas)
