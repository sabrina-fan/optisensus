;(function () {
  'use strict'
  const { $, $$, esc, ico, store, toast, sheet, report, input, note, artBox } = OS
  const { state, POS, head, unzipStore, render, pages } = icWorkbench

  function saveAssets() {
    store.set('assets', state.assets)
  }
  function savePrompts() {
    store.set('prompts', state.prompts)
  }

  function itemArt(a, i) {
    if (a.src && a.kind !== 'text' && a.kind !== 'audio' && a.kind !== 'video') {
      return `<img class="art" src="${esc(a.src)}" alt="" style="object-fit:cover">`
    }
    return artBox(a.name, a.pos || POS[i % POS.length], a.filter || '')
  }

  /* ─────────────── 素材 / 素材库 / 提示词 ─────────────── */

  function collectionsPage(kind) {
    const isPrompt = kind === 'prompts'
    const items = isPrompt ? state.prompts : state.assets
    const name = isPrompt ? '提示词库' : kind === 'library' ? '素材库' : '我的素材'
    const overline = (kind === 'gallery' ? '工作空间' : isPrompt || kind === 'library' ? '创作工具' : '工作空间') + ' / 无限画布'
    const folders = ['全部', ...new Set(items.map((a) => a.folder || '未分类'))]
    const actions = isPrompt
      ? `<button type="button" class="btn primary" id="newPromptBtn">${ico('plus')}新建提示词</button><button type="button" class="btn" id="exportListBtn">导出清单</button>`
      : `<label class="btn primary" style="position:relative;overflow:hidden">${ico('upload')}上传素材<input type="file" id="uploadAsset" accept="image/*,video/*,audio/*" multiple style="position:absolute;inset:0;opacity:0;cursor:pointer"></label>` +
        `<button type="button" class="btn" id="importPackBtn">导入素材包</button><button type="button" class="btn" id="exportPackBtn">导出素材包</button><button type="button" class="btn" id="exportListBtn">导出清单</button>`
    return (
      head(name, overline, actions) +
      `<div class="card" style="padding:12px 14px;margin-bottom:12px">` +
      `<label class="field" style="margin:0 0 10px"><span class="sr-only">搜索名称</span><input type="search" id="q" placeholder="搜索名称" aria-label="搜索名称"></label>` +
      `<div class="chip-row" id="folders">${folders.map((f) => `<button type="button" class="chip" data-folder="${esc(f)}" aria-pressed="${f === '全部'}">${esc(f)}</button>`).join('')}</div>` +
      `</div>` +
      `<div class="section-head"><h2 id="itemCount">${items.length} 项</h2><span class="rule"></span></div>` +
      `<div class="shelf" id="shelf">` +
      items
        .map(
          (a, i) =>
            `<button type="button" class="tile" data-item="${i}" data-name="${esc((a.name + ' ' + (a.folder || '')).toLowerCase())}">${itemArt(a, i)}<div class="meta"><b>${esc(a.name)}</b><small>${esc(a.folder || '未分类')}${a.system ? ' · 系统' : ''}</small></div></button>`,
        )
        .join('') +
      `</div>`
    )
  }

  function wireCollections(kind) {
    const isPrompt = kind === 'prompts'
    const items = isPrompt ? state.prompts : state.assets
    const main = $('#icMain')
    let folder = '全部'
    const applyFilter = () => {
      const q = ($('#q', main).value || '').trim().toLowerCase()
      let shown = 0
      $$('.tile', main).forEach((t) => {
        const item = items[Number(t.dataset.item)]
        const ok = (!q || t.dataset.name.includes(q)) && (folder === '全部' || (item.folder || '未分类') === folder)
        t.hidden = !ok
        if (ok) shown++
      })
      $('#itemCount', main).textContent = shown + ' 项'
    }
    $('#q', main).addEventListener('input', applyFilter)
    $$('[data-folder]', main).forEach((b) =>
      b.addEventListener('click', () => {
        folder = b.dataset.folder
        $$('[data-folder]', main).forEach((x) => x.setAttribute('aria-pressed', String(x === b)))
        applyFilter()
      }),
    )
    $$('.tile', main).forEach((t) =>
      t.addEventListener('click', () => {
        viewEntry(isPrompt, Number(t.dataset.item))
      }),
    )
    const el = (id) => $('#' + id, main)
    if (el('exportListBtn'))
      el('exportListBtn').addEventListener('click', () => {
        OS.download('list.json', JSON.stringify(items.map((item) => { const entry = { ...item }; delete entry.src; return entry })), 'application/json')
        toast('已导出清单')
      })
    if (isPrompt) {
      el('newPromptBtn').addEventListener('click', newPrompt)
    } else {
      el('uploadAsset').addEventListener('change', uploadAssets)
      el('importPackBtn').addEventListener('click', importPack)
      el('exportPackBtn').addEventListener('click', exportPack)
    }
  }

  function newPrompt() {
    sheet({
      title: '新建提示词',
      overline: 'Prompt',
      html: input('名称', '', 'entryName') + input('分类', '收藏', 'folder') + note('', 'promptBody', '提示词正文') + `<button type="button" class="btn primary" id="saveEntry">保存</button>`,
      onOpen(dlg) {
        $('#saveEntry', dlg).addEventListener('click', () => {
          const name = $('#entryName', dlg).value.trim()
          if (!name) return report('请填写名称')
          state.prompts.push({ name, folder: $('#folder', dlg).value.trim() || '未分类', body: $('#promptBody', dlg).value })
          savePrompts()
          dlg.close()
          render()
        })
      },
    })
  }

  function uploadAssets(e) {
    const files = Array.from(e.target.files || [])
    if (!files.length) return
    let pending = files.length
    for (const f of files) {
      const top = (f.type || '').split('/')[0]
      const kind = top === 'audio' ? 'audio' : top === 'video' ? 'video' : 'image'
      const finish = (src) => {
        state.assets.push({ name: f.name.replace(/\.[^.]+$/, ''), folder: '我的上传', kind, src, pos: POS[state.assets.length % POS.length] })
        if (--pending === 0) {
          saveAssets()
          render()
          toast('已上传 ' + files.length + ' 项素材 · 仅保存在本页')
        }
      }
      if (f.size < 3500000) {
        const r = new FileReader()
        r.onload = () => finish(typeof r.result === 'string' ? r.result : '')
        r.onerror = () => finish('')
        r.readAsDataURL(f)
      } else finish('')
    }
    e.target.value = ''
  }

  function importPack() {
    const inp = document.createElement('input')
    inp.type = 'file'
    inp.accept = '.zip,application/zip'
    inp.onchange = async () => {
      const f = inp.files && inp.files[0]
      if (!f) return
      try {
        const zip = await unzipStore(f)
        const doc = JSON.parse(new TextDecoder().decode(zip.get('assets.json')))
        const list = (doc.assets || []).map((a) => ({ name: String(a.name || '素材'), folder: String(a.folder || '导入'), kind: ['audio', 'video'].includes(a.kind) ? a.kind : 'image', src: typeof a.src === 'string' && a.src.startsWith('data:') ? a.src : '' }))
        state.assets.push(...list)
        saveAssets()
        render()
        toast('已新增 ' + list.length + ' 项素材')
      } catch {
        toast('导入失败，请检查素材包')
      }
    }
    inp.click()
  }

  function exportPack() {
    const blob = OS.zipStore([{ name: 'assets.json', data: JSON.stringify({ app: 'infinite-canvas', version: 1, assets: state.assets }) }])
    OS.download('素材库.zip', blob, 'application/zip')
    toast('已导出素材包')
  }

  function assetPreview(v, i) {
    if (!v.src) return artBox(v.name, v.pos || POS[i % POS.length], v.filter || '')
    if (v.kind === 'video') return `<video controls src="${esc(v.src)}" style="width:100%;border-radius:12px"></video>`
    if (v.kind === 'audio') return `<audio controls src="${esc(v.src)}" style="width:100%"></audio>`
    return `<img src="${esc(v.src)}" alt="" style="width:100%;border-radius:12px">`
  }

  function viewEntry(isPrompt, i) {
    const v = (isPrompt ? state.prompts : state.assets)[i]
    if (!v) return
    const body = isPrompt ? note(v.body || '', 'promptText', '提示词正文') : assetPreview(v, i)
    const buttons = isPrompt
      ? `<button type="button" class="btn primary" id="usePrompt">引用到生图</button>` +
        (v.system ? `<button type="button" class="btn" id="toAsset">加入我的素材</button>` : '') +
        `<button type="button" class="btn danger" id="deleteEntry">删除</button>`
      : `<button type="button" class="btn primary" id="placeEntry">放入画布</button><button type="button" class="btn danger" id="deleteEntry">删除</button>`
    sheet({
      title: v.name,
      overline: isPrompt ? 'Prompt' : 'Asset',
      html: body + `<div class="row" style="margin-top:12px">${buttons}</div>`,
      onOpen(dlg) {
        const del = $('#deleteEntry', dlg)
        del.addEventListener('click', () => {
          ;(isPrompt ? state.prompts : state.assets).splice(i, 1)
          if (isPrompt) savePrompts()
          else saveAssets()
          dlg.close()
          render()
        })
        const use = $('#usePrompt', dlg)
        if (use)
          use.addEventListener('click', () => {
            store.set('imagePrompt', $('#promptText', dlg).value)
            dlg.close()
            location.hash = 'image'
            if (location.hash === '#image') render()
          })
        const toAsset = $('#toAsset', dlg)
        if (toAsset)
          toAsset.addEventListener('click', () => {
            state.assets.push({ name: v.name, folder: '提示词', kind: 'text', body: $('#promptText', dlg).value, pos: POS[0] })
            saveAssets()
            dlg.close()
            toast('已添加')
          })
        const place = $('#placeEntry', dlg)
        if (place)
          place.addEventListener('click', () => {
            const kind = ['text', 'audio', 'video'].includes(v.kind) ? v.kind : 'image'
            const node = { id: 1, kind, name: v.name, text: v.body || '', x: 0, y: 0 }
            if (v.src && v.src.startsWith('data:')) node.src = v.src
            else if (kind === 'image' || kind === 'audio') node.art = true
            OS.openBoard(v.name, { nodes: [node], edges: [] })
          })
      },
    })
  }

  Object.assign(pages, {
    assets: [() => collectionsPage('assets'), () => wireCollections('assets')],
    library: [() => collectionsPage('library'), () => wireCollections('library')],
    prompts: [() => collectionsPage('prompts'), () => wireCollections('prompts')],
  })
})()
