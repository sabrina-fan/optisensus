/* Optisensus · 无限画布首稿（原生 JS，离线运行，不发起网络请求） */
;(function (app) {
  'use strict'

  const {
    initTheme,
    state,
    clone,
    BUILTIN_ASSETS,
    sampleBoardObject,
    leftPanelEl,
    inspectorEl,
    libraryEl,
    applyView,
    renderAll,
    fit,
    hint,
    DEFAULT_HINT,
    consumeIncoming,
    htmlEl,
  } = app

  /* ─────────────── 初始化 ─────────────── */

  function init() {
    initTheme()
    state.assets = clone(BUILTIN_ASSETS)
    state.boards.push(sampleBoardObject())
    state.activeId = 'b1'
    leftPanelEl.inert = true
    inspectorEl.inert = true
    libraryEl.inert = true
    applyView()
    renderAll()
    fit(false)
    hint(DEFAULT_HINT)
    consumeIncoming()
    requestAnimationFrame(() => {
      requestAnimationFrame(() => htmlEl.classList.remove('theme-boot'))
    })
  }

  delete window.OptisensusCanvas
  init()
})(window.OptisensusCanvas)
