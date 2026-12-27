/* CY·Studio 共用状态与剪辑上下文。各普通脚本注册完毕后由 cy.js 启动。 */
const CyStudio = (function () {
  'use strict'
  const { $, store, ico, esc, closeSheet } = OS

  const view = $('#view')
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2))
  const clone = (v) => JSON.parse(JSON.stringify(v))
  const POS = ['50% 55%', '82% 30%', '18% 72%', '62% 42%']
  const tempFiles = new Map()

  /* ─────────────── 状态 ─────────────── */

  const state = {
    cut: 0,
    cutVersion: store.get('cyCutVersion', 1),
    annotations: store.get('cyAnnotations', [
      { id: 'n1', version: 'sample', frame: 86, text: '雾气再收一点，远处山脊的轮廓会更清楚。', stamp: '14:32' },
      { id: 'n2', version: 'final', frame: 152, text: '转场略快，这里多留两三帧，让情绪落稳。', stamp: '14:18' },
      { id: 'n3', version: 'history', frame: 48, text: '旧版整体偏灰，暗部层次比现在弱一档。', stamp: '昨天' },
    ]),
    pendingStills: [],
    edits: new Map(Object.entries(store.get('cyEdits', {}))),
    histories: new Map(Object.entries(store.get('cyHistories', {}))),
    currentKey: '',
    cutSources: ['代码动画', '图书'],
    bookMode: store.get('cyBookMode', 0),
    bookTitle: store.get('cyBookTitle', '荒漠来信'),
    activeBook: store.get('activeBook', 'sample-0'),
    jobIndex: -1,
    batchFiles: [],
    pairings: [],
    codeIndex: 0,
    books: store.get('books', {}),
    titles: store.get('titles', ['荒漠来信', '沙丘之上', '远方的风']),
    bookIds: store.get('bookIds', ['sample-0', 'sample-1', 'sample-2']),
    styles: store.get('styles', ['电影感', '复古胶片', '极简留白']),
    localShots: ['开场', '远景', '翻书', '细节'].map((name) => ({ name })),
    styleFile: '',
    codeLayout: 'A · 海报',
    proposal: null,
    frameSeek: store.get('cyFrameSeek', null),
  }

  function keepEditData() {
    if (state.currentKey) state.histories.set(state.currentKey, { annotations: state.annotations, cutVersion: state.cutVersion })
    store.set('cyEdits', Object.fromEntries(state.edits))
    store.set('cyHistories', Object.fromEntries(state.histories))
    store.set('cyAnnotations', state.annotations)
    store.set('cyCutVersion', state.cutVersion)
    store.set('books', state.books)
    store.set('titles', state.titles)
    store.set('styles', state.styles)
    store.set('bookIds', state.bookIds)
    store.set('activeBook', state.activeBook)
    store.set('cyBookMode', state.bookMode)
    store.set('cyBookTitle', state.bookTitle)
  }

  /* ─────────────── 路由 ─────────────── */

  let player = { run: false, start: 0, raf: 0 }

  function stopPlayer() {
    player.run = false
    cancelAnimationFrame(player.raf)
  }

  function cyTop(name, extra) {
    return (
      `<header class="cy-top">` +
      `<a class="cy-back" href="#home">${ico('arrow-left')}创作工作台</a>` +
      `<div class="cy-top-title"><span class="overline">CY · Studio</span><h1>${esc(name)}</h1></div>` +
      `<div class="cy-top-actions"><button type="button" class="cy-ghost" id="historyTopBtn">历史任务</button><button type="button" class="cy-ghost" id="supplierBtn">供应商设置</button>${extra || ''}</div>` +
      `</header>`
    )
  }

  function wireTop() {
    const h = $('#historyTopBtn')
    if (h) h.addEventListener('click', () => CyStudio.history.historyPanel())
    const s = $('#supplierBtn')
    if (s) s.addEventListener('click', CyStudio.code.supplier)
  }

  function openCut(i) {
    state.cut = i
    closeSheet()
    stopPlayer()
    if (location.hash === '#cy-edit') CyStudio.render()
    else location.hash = 'cy-edit'
  }

  /* ─────────────── 工程剪辑 ─────────────── */

  function swapCut() {
    const k = state.cut ? state.activeBook + ':' + state.jobIndex : '代码动画:' + CyStudio.code.codeJob().id
    if (k === state.currentKey) return
    state.pendingStills = []
    if (state.currentKey) state.histories.set(state.currentKey, { annotations: state.annotations, cutVersion: state.cutVersion })
    state.currentKey = k
    state.annotations = state.histories.get(k)?.annotations || state.annotations
    state.cutVersion = state.histories.get(k)?.cutVersion || 1
  }

  function editState() {
    if (!state.edits.has(state.currentKey)) state.edits.set(state.currentKey, { caption: '风吹过山脊', tracks: [{}, {}, {}], versions: [], removed: false, paused: false })
    const e = state.edits.get(state.currentKey)
    if (!e.versions.some((x) => x.v === state.cutVersion)) e.versions.push(snapshot(e, state.cutVersion))
    return e
  }

  function snapshot(e, v) {
    return clone({ caption: e.caption, tracks: e.tracks, annotations: state.annotations, v })
  }

  const trackNo = () => Math.min(2, Math.floor(Number($('#seek')?.value || 0) / 1800))
  const trackLength = (i) => (i === 2 ? 1.4 : 1.8)

  return { POS, cyTop, wireTop, openCut, state, stopPlayer, view, swapCut, editState, tempFiles, trackNo, player, trackLength, snapshot, keepEditData, clone, uid }
})()
