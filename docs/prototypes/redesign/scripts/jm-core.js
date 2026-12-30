/* Optisensus · 即梦工作台：口播任务、分镜、报价、复核、合成与模板（离线演示） */
const jmStudio = (function () {
  'use strict'
  const { store, report } = OS

  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2))
  const clone = (v) => JSON.parse(JSON.stringify(v))
  const POS = ['50% 55%', '82% 30%', '18% 72%', '62% 42%']
  const tempFiles = new Map()

  const PLACES = ['产品工厂', '别墅生活', '豪华游艇', '豪华游船', '海边出行', '城市日常']
  /* ─────────────── 任务状态 ─────────────── */

  const tasks = store.get('jmTasks', [
    { name: '沙丘之上', createdAt: '2026-04-10', text: '日落前的最后五分钟，风把沙丘一层层推向远方。\n沿着这条金色的山脊，和我一起走进暮色。', tour: false },
    { name: '黄昏漫游', createdAt: '2026-04-09', text: '跟我从营地出发，沿着这条小路走到观景台。\n今天的最后一站，是落日下的沙海。', tour: true },
  ])
  let current = Math.min(store.get('jmCurrent', 0), Math.max(0, tasks.length - 1))
  if (current < 0) current = 0
  const recycle = store.get('jmRecycle', [])
  const people = store.get('jmPeople', [{ name: '阿宁 · 温暖叙述' }, { name: '小禾 · 明快自然' }])
  const state = {
    current,
    preferred: store.get('jmPreferred', 0),
    authorized: true,
    portraitIdx: 0,
    portraitRun: false,
  }

  function markDraft() {
    store.set('jmTasks', tasks)
    store.set('jmCurrent', state.current)
    store.set('jmRecycle', recycle)
    store.set('jmPeople', people)
    store.set('jmPreferred', state.preferred)
  }

  function task() {
    const t = tasks[state.current] || tasks[0]
    if (!Array.isArray(t.checks)) t.checks = []
    return t
  }

  function parts() {
    return task().text.split('\n').map((s) => s.trim()).filter(Boolean)
  }

  function signature() {
    const t = task()
    return JSON.stringify([t.text, t.story, t.person, t.voice, t.tour, t.place, t.lens, t.route, t.plan, t.refs, t.refMedia, t.outfit, t.clothing, t.backdrop, t.durations, t.hints, t.tails])
  }

  function validParts() {
    return !task().waiting && task().signature === signature() && parts().length > 0 && task().stage !== '已暂停'
  }

  function hasClip(i) {
    const t = task()
    return t.signature === signature() && !t.waiting && !!(t.clips?.[i] || t.regenerated?.[i] || t.receipt)
  }

  const amount = (t = task()) => Number(t.spent || 0)
  const budget = (t = task()) => Number(t.budget || 600)

  function invalidate(t = task()) {
    if (t.waiting) return
    t.stage = '草稿'
    t.signature = ''
    t.checks = []
    t.waiting = false
    t.regenerated = {}
  }

  function allowed(cost = 0) {
    if (!state.authorized) {
      jmStudio.platformLogin()
      return false
    }
    if (cost + amount() > budget()) {
      jmStudio.budgetPanel()
      report('余额不足，还差 ' + (cost + amount() - budget()) + ' 积分')
      return false
    }
    return true
  }

  function localURL(file) {
    const url = URL.createObjectURL(file)
    tempFiles.set(url, file)
    return url
  }

  function mvDownload(file, name) {
    OS.download(name, file, file.type)
  }

  function mediaEvent(el, event) {
    return new Promise((resolve, reject) => {
      const stop = new AbortController()
      const timer = setTimeout(fail, 8000)
      function finish() {
        clearTimeout(timer)
        stop.abort()
      }
      function fail() {
        finish()
        reject(Error('媒体无法解码或定位，请检查文件'))
      }
      el.addEventListener(event, () => { finish(); resolve() }, { signal: stop.signal })
      el.addEventListener('error', fail, { signal: stop.signal })
    })
  }

  async function soundData(src) {
    const blob = tempFiles.get(src)
    if (!blob) throw new Error('请选择本地文件')
    const ctx = new AudioContext()
    try {
      return await ctx.decodeAudioData(await blob.arrayBuffer())
    } finally {
      void ctx.close()
    }
  }

  const clipVersion = (t, i) => t.picked?.[i] || t.versions?.[i] || 1

  return {
    uid, clone, POS, tempFiles, PLACES, tasks, recycle, people, state, markDraft, task, parts,
    signature, validParts, hasClip, amount, budget, invalidate, allowed, localURL, mvDownload,
    mediaEvent, soundData, clipVersion,
  }
})()
