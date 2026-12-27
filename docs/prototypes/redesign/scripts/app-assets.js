;(function (app) {
  'use strict'

  const {
    KINDS,
    state,
    toast,
    renderPanel,
    addNode,
    findFreeSpotFrom,
    hint,
    nodeImageSrc,
    openInspector,
    loadImage,
    ART,
    mutate,
    board,
    makeNodeRecord,
    $,
  } = app

  function assetKind(node) {
    if (node.kind === 'audio') return 'audio'
    if (node.kind === 'video' || node.kind === 'panorama') return 'image'
    const category = KINDS[node.kind].category
    return ['audio', 'video'].includes(category) ? category : 'image'
  }
  function saveAsset(node) {
    state.assets.push({
      name: node.name,
      folder: '画布',
      kind: assetKind(node),
      src: node.src && node.src.startsWith('data:') ? node.src : '',
      art: !!(node.art || node.shot || node.src === ''),
      pos: '50% 50%',
      filter: 'none',
    })
    toast('已加入我的素材')
    if (state.leftOpen && state.leftTab === 'assets') renderPanel()
  }

  function takeShot(node, label) {
    addNode(
      'image',
      { name: label, art: true, caption: '' },
      node.id,
      findFreeSpotFrom(node.x + (node.w || 420) + 56, node.y, 324, 230),
    )
    hint(`已${label} · 本地示例`)
  }

  function separateAudio(node) {
    addNode(
      'audio',
      {
        name: '分离音频',
        art: true,
        file: node.name + '.wav',
        duration: Math.round(node.motionDur || 5),
        seed: 5,
      },
      node.id,
      findFreeSpotFrom(
        node.x + 40,
        node.y + (state.nodeEls.get(node.id)?.offsetHeight || 320) + 40,
        424,
        130,
      ),
    )
    hint('已分离音频 · 本地示例')
  }

  function downloadNode(node) {
    const src = node.src || nodeImageSrc(node)
    if (!src) {
      toast('请先导入媒体')
      return
    }
    const ext = node.kind === 'video' && node.src ? 'mp4' : node.kind === 'audio' && node.src ? 'wav' : 'jpg'
    const a = document.createElement('a')
    a.href = src
    a.download = `${node.name}.${ext}`
    document.body.append(a)
    a.click()
    a.remove()
    toast('已开始下载')
  }

  async function runImageTool(node, mode) {
    if (['crop', 'mask', 'prompt'].includes(mode)) {
      openInspector(mode, { nodeId: node.id })
      return
    }
    if (mode === 'split') {
      try {
        const img = await loadImage(nodeImageSrc(node) || ART.dune)
        mutate(() => {
          const b = board()
          const baseX = node.x + (node.w || 324) + 56
          const baseY = node.y
          for (let i = 0; i < 4; i++) {
            const cw = Math.floor(img.width / 2)
            const ch = Math.floor(img.height / 2)
            const c = document.createElement('canvas')
            c.width = cw
            c.height = ch
            c.getContext('2d').drawImage(img, cw * (i % 2), ch * Math.floor(i / 2), cw, ch, 0, 0, cw, ch)
            const spot = findFreeSpotFrom(baseX + (i % 2) * 340, baseY + Math.floor(i / 2) * 250, 324, 200)
            const child = makeNodeRecord(
              'image',
              { name: `切图 ${i + 1}`, src: c.toDataURL('image/jpeg', 0.9), art: false },
              spot,
            )
            b.nodes.push(child)
            b.edges.push([node.id, child.id])
          }
          b.selection = []
        })
        toast('已切分为 4 个图片节点 · 本地示例')
      } catch {
        toast('图片无法解码')
      }
      return
    }
    if (mode === 'upscale') {
      try {
        const img = await loadImage(nodeImageSrc(node) || ART.dune)
        const c = document.createElement('canvas')
        c.width = img.width * 2
        c.height = img.height * 2
        const g = c.getContext('2d')
        g.imageSmoothingQuality = 'high'
        g.drawImage(img, 0, 0, c.width, c.height)
        const spot = findFreeSpotFrom(node.x + (node.w || 324) + 56, node.y, 324, 230)
        addNode(
          'image',
          { name: node.name + ' · 放大', src: c.toDataURL('image/jpeg', 0.9), art: false },
          node.id,
          spot,
        )
        toast('已生成放大节点 · 本地示例')
      } catch {
        toast('图片无法解码')
      }
    }
  }

  const REPLACE_LABEL = { image: '图片', video: '视频', audio: '音频', panorama: '全景图' }

  /* ─────────────── 本地媒体上传 ─────────────── */

  function pickUpload(node, replace) {
    state.uploadTarget = { nodeId: node ? node.id : null, replace: !!replace }
    const input = $('#nodeUpload')
    input.accept = node
      ? node.kind === 'video'
        ? 'video/*'
        : node.kind === 'audio'
          ? 'audio/*'
          : 'image/*'
      : 'image/*,audio/*,video/*'
    input.value = ''
    input.click()
  }

  function applyMediaFile(file, node, point) {
    const top = (file.type || '').split('/')[0]
    if (!['image', 'video', 'audio'].includes(top)) {
      hint('仅支持图片、音频和视频')
      return
    }
    if (node) {
      const want = node.kind === 'panorama' ? 'image' : node.kind
      if (top !== want) {
        hint('请使用同类素材替换')
        return
      }
      const url = URL.createObjectURL(file)
      mutate(() => {
        node.src = url
        node.art = false
        node.shot = false
        if (top === 'audio') {
          node.file = file.name
          node.duration = node.duration || 5
        }
        if (top === 'video') node.clip = node.clip || file.name
      })
      hint(`已替换${KINDS[node.kind].label}`)
      return
    }
    const url = URL.createObjectURL(file)
    const kind = top
    const extra = {
      name: file.name.replace(/\.[^.]+$/, '') || KINDS[kind].label,
      src: url,
      prompt: undefined,
    }
    if (kind === 'video')
      Object.assign(extra, { shot: false, motion: '缓慢推进', motionDur: 5, clip: file.name })
    if (kind === 'audio') Object.assign(extra, { file: file.name, duration: 5, art: false, seed: 4 })
    addNode(kind, extra, null, point)
    hint(`已添加${file.name}`)
  }

  Object.assign(app, {
    takeShot,
    REPLACE_LABEL,
    pickUpload,
    saveAsset,
    separateAudio,
    runImageTool,
    downloadNode,
    applyMediaFile,
  })
})(window.OptisensusCanvas)
