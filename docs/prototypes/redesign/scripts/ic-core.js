/* Optisensus · 无限画布工作台子页：我的画布 / 素材 / 生图 / 视频 / 文案成片 / 复刻 / Popost / 工作流 / 导演台 / Hypit / 深度 / 账号 / 模型 */
const icWorkbench = {}

;(function () {
  'use strict'
  const { $, $$, esc, ico, store } = OS

  const view = $('#view')
  const POS = ['50% 55%', '82% 30%', '18% 72%', '62% 42%', '35% 68%']
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2))

  /* ─────────────── 状态 ─────────────── */

  const DEFAULT_ASSETS = [
    { name: '暮色沙丘', folder: '风光', kind: 'image', art: true, pos: POS[0] },
    { name: '晚霞', folder: '风光', kind: 'image', art: true, pos: POS[1], filter: 'hue-rotate(-24deg) saturate(1.05)' },
    { name: '山脊', folder: '风光', kind: 'image', art: true, pos: POS[2], filter: 'sepia(.22) contrast(1.05)' },
  ]
  const DEFAULT_PROMPTS = [
    { name: '电影逆光', folder: '风光', body: '旅人沿山脊向前，柔和逆光。' },
    { name: '复古胶片', folder: '风光', body: '暮色沙丘，暖调胶片颗粒。' },
    { name: '黑白纪实', folder: '风光', body: '风蚀沙纹特写，黑白高反差。' },
  ]
  const filmDefaults = { mode: '动效视频', ratio: '16:9', layout: '纸上杂志', dub: '系统语音' }

  const state = {
    assets: store.get('assets', DEFAULT_ASSETS),
    prompts: store.get('prompts', DEFAULT_PROMPTS),
    drafts: store.get('drafts', ['沙丘之上', '潮汐轨迹', '荒漠来信']),
    myFlows: store.get('flows', []),
    flowJobs: store.get('flowJobs', []),
    films: store.get('films', []),
    sequence: ['风吹过沙丘', '旅人回头'],
    shotsMeta: [],
    remakePrefs: { sound: true, depth: false, mode: '保留原声', level: 100, separate: false, align: true, source: '自动旁白' },
    sceneOwner: 'remake',
    depthJob: store.get('depth', null),
    depthOrigin: null,
    scriptRatios: {},
    scriptSecs: {},
    filter: '',
    folder: '全部',
  }
  const tempFiles = new Map()

  /* ─────────────── 导航 ─────────────── */

  const IC_PAGES = [
    ['gallery', '我的画布', 'nodes'],
    ['assets', '我的素材', 'image'],
    ['library', '素材库', 'assets'],
    ['image', '生图工作台', 'image'],
    ['video', '视频创作台', 'video'],
    ['script', '文案成片', 'text'],
    ['remake', '视频复刻', 'refresh'],
    ['popost', 'Popost 创作', 'sparkles'],
    ['prompts', '提示词库', 'prompt'],
    ['flows', '图片工作流', 'link'],
    ['director', '三维导演台', 'camera'],
    ['hypit', '模型生成 · Hypit', 'video'],
    ['depth', '深度捕捉', 'audio'],
    ['account', '账号管理', 'user'],
    ['models', '模型与设置', 'settings'],
  ]
  const GROUP_OF = { gallery: '工作空间', image: '创作工具', flows: '进阶工具', account: '个人设置' }

  function railHtml(active) {
    return IC_PAGES.map(
      ([id, name, icon]) =>
        (GROUP_OF[id] ? `<small>${GROUP_OF[id]}</small>` : '') +
        `<button type="button" class="${id === active ? 'on' : ''}" data-go="${id}"${id === active ? ' aria-current="true"' : ''}>${ico(icon)}${esc(name)}</button>`,
    ).join('')
  }

  function head(name, overline, actions) {
    return `<div class="page-head"><div class="grow"><div class="overline">${overline}</div><h1>${esc(name)}</h1></div><div class="row">${actions || ''}</div></div>`
  }

  /* ─────────────── ZIP 读取（仅存储模式） ─────────────── */

  async function unzipStore(file) {
    const buf = new Uint8Array(await file.arrayBuffer())
    const dv = new DataView(buf.buffer)
    let e = buf.length - 22
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--
    if (e < 0) throw new Error('归档损坏')
    const count = dv.getUint16(e + 10, true)
    let pos = dv.getUint32(e + 16, true)
    const out = new Map()
    for (let k = 0; k < count; k++) {
      if (dv.getUint32(pos, true) !== 0x02014b50) throw new Error('目录损坏')
      const method = dv.getUint16(pos + 10, true)
      const size = dv.getUint32(pos + 20, true)
      const nameLen = dv.getUint16(pos + 28, true)
      const extraLen = dv.getUint16(pos + 30, true)
      const commentLen = dv.getUint16(pos + 32, true)
      const local = dv.getUint32(pos + 42, true)
      const name = new TextDecoder().decode(buf.subarray(pos + 46, pos + 46 + nameLen))
      if (method !== 0) throw new Error('仅支持未压缩归档')
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true)
      out.set(name, buf.subarray(start, start + size))
      pos += 46 + nameLen + extraLen + commentLen
    }
    return out
  }

  /* ─────────────── 渲染 ─────────────── */

  const pages = {}

  function render() {
    const id = (location.hash.slice(1) || 'gallery').split(':')[0]
    const active = IC_PAGES.find((p) => p[0] === id) ? id : 'gallery'
    OS.mountTopbar('canvas')
    view.innerHTML = `<section class="page-wrap"><div class="ic-layout"><aside class="rail" aria-label="无限画布导航">${railHtml(active)}</aside><section id="icMain"></section></div></section>`
    const main = $('#icMain')
    const [build, wire] = pages[active] || pages.gallery
    main.innerHTML = build()
    wire()
    $$('.rail [data-go]', view).forEach((b) =>
      b.addEventListener('click', () => {
        location.hash = b.dataset.go
        if (location.hash === '#' + b.dataset.go) render()
      }),
    )
  }

  Object.assign(icWorkbench, { state, POS, uid, filmDefaults, tempFiles, head, unzipStore, render, pages })
})()
