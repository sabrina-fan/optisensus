;(function (app) {
  'use strict'

  const { board, nodeSize, visibleBox, clamp } = app

  /* ─────────────── 节点操作 ─────────────── */

  function overlapsAt(px, py, w, h) {
    const b = board()
    return b.nodes.some((n) => {
      const { nw, nh } = nodeSize(n)
      return px < n.x + nw + 18 && px + w + 18 > n.x && py < n.y + nh + 18 && py + h + 18 > n.y
    })
  }

  function findFreeSpotFrom(x, y, w, h) {
    const px = Math.round(x)
    const py = Math.round(y)
    if (!overlapsAt(px, py, w, h)) return [px, py]
    // 先轻微下移，保持贴近来源节点的常规落点
    for (let i = 1; i <= 3; i++) {
      if (!overlapsAt(px, py + i * 44, w, h)) return [px, py + i * 44]
    }
    // 再沿顺时针方向由近及远寻找空位，避免被挤到视口外
    const sx = w + 40
    const sy = h + 40
    const ring = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ]
    for (let r = 1; r <= 8; r++) {
      for (const [dx, dy] of ring) {
        const cx = Math.round(x + dx * sx * r)
        const cy = Math.round(y + dy * sy * r)
        if (!overlapsAt(cx, cy, w, h)) return [cx, cy]
      }
    }
    return [px, py + 44]
  }

  function overlapArea(px, py, w, h) {
    let area = 0
    const b = board()
    for (const n of b.nodes) {
      const { nw, nh } = nodeSize(n)
      const ox = Math.min(px + w + 18, n.x + nw + 18) - Math.max(px, n.x)
      const oy = Math.min(py + h + 18, n.y + nh + 18) - Math.max(py, n.y)
      if (ox > 0 && oy > 0) area += ox * oy
    }
    return area
  }

  function freeSpotFor(w, h) {
    const b = board()
    const { W, H, leftInset, rightInset } = visibleBox()
    const v = b.view
    const padL = leftInset + 84
    const padR = rightInset + 28
    const padT = 74
    const padB = 92
    const minX = (padL - v.x) / v.zoom
    const maxX = (W - padR - v.x) / v.zoom - w
    const minY = (padT - v.y) / v.zoom
    const maxY = (H - padB - v.y) / v.zoom - h
    const cx = (leftInset + (W - rightInset)) / 2
    const cy = H / 2
    if (maxX < minX || maxY < minY) {
      return findFreeSpotFrom((cx - v.x) / v.zoom - w / 2, (cy - v.y) / v.zoom - h / 2, w, h)
    }
    const wantX = clamp((cx - v.x) / v.zoom - w / 2, minX, maxX)
    const wantY = clamp((cy - v.y) / v.zoom - h / 2, minY, maxY)
    return gridSpot({ minX, maxX, minY, maxY }, w, h, wantX, wantY)
  }

  function gridSpot({ minX, maxX, minY, maxY }, w, h, wantX, wantY) {
    // 在可见区域内按网格选距视野中心最近、重叠最少的落点，保证新节点留在屏幕内
    let best = null
    const cols = 9
    const rows = 7
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const x = minX + ((maxX - minX) * gx) / (cols - 1)
        const y = minY + ((maxY - minY) * gy) / (rows - 1)
        const area = overlapArea(x, y, w, h)
        if (best && area > best.area) continue
        const d = Math.hypot((x - wantX) * 0.8, y - wantY)
        if (!best || area < best.area - 400 || d < best.d) best = { x, y, area, d }
        if (area === 0 && d < 90) return [Math.round(x), Math.round(y)]
      }
    }
    return [Math.round(best.x), Math.round(best.y)]
  }

  Object.assign(app, { findFreeSpotFrom, freeSpotFor })
})(window.OptisensusCanvas)
