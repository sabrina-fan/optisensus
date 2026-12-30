export function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '') {
  const node = document.createElement(tag)
  node.textContent = text
  return node
}

export function button(label: string, action: () => void) {
  const node = element('button', label)
  node.type = 'button'
  node.onclick = action
  return node
}

function kind(file: File) {
  if (/\.(png|jpe?g|webp)$/iu.test(file.name)) return '图片'
  if (/\.(mp4|mov|m4v|webm)$/iu.test(file.name)) return '视频'
  return '其他'
}

const pathOf = (file: File) => file.webkitRelativePath || file.name

function preview(file: File, urls: string[]) {
  const media = kind(file) === '图片' ? element('img') : element('video')
  if (media instanceof HTMLVideoElement) {
    media.controls = true
    media.preload = 'metadata'
  } else media.alt = file.name
  media.draggable = false
  media.onerror = () => media.replaceWith(element('span', '无法预览'))
  media.src = URL.createObjectURL(file)
  urls.push(media.src)
  return media
}

function tile(
  file: File,
  urls: string[],
  selected: Set<File>,
  update: () => void,
  drag: ((files: File[]) => void) | undefined,
) {
  const card = element('div')
  const label = element('label', pathOf(file))
  label.title = pathOf(file)
  const valid =
    kind(file) !== '其他' &&
    file.size > 0 &&
    file.size <= 300 * 1024 * 1024 &&
    !/(^|\/)[.~$]/u.test(pathOf(file))
  if (valid && drag) {
    const check = element('input')
    check.type = 'checkbox'
    check.checked = selected.has(file)
    check.onchange = () => {
      if (check.checked) selected.add(file)
      else selected.delete(file)
      update()
    }
    label.prepend(check)
    card.draggable = true
    card.ondragstart = (event) => {
      drag(selected.has(file) ? [...selected] : [file])
      event.dataTransfer?.setData('application/x-cy-local', 'selection')
    }
    card.ondragend = () => {
      drag([])
    }
  }
  card.append(valid ? preview(file, urls) : element('span', '不可导入'), label)
  return card
}

function selectionTools(tools: HTMLElement, upload?: (files: File[]) => void) {
  const selected = new Set<File>()
  const submit = button('导入所选', () => upload?.([...selected]))
  const drop = element('div', '拖到这里导入项目')
  drop.className = 'cy-local-drop'
  let dragging: File[] = []
  const drag = upload
    ? (items: File[]) => {
        dragging = items
      }
    : undefined
  drop.ondragover = (event) => {
    if (dragging.length) event.preventDefault()
  }
  drop.ondrop = (event) => {
    event.preventDefault()
    if (dragging.length) upload?.(dragging)
    dragging = []
  }
  if (upload) tools.append(submit, drop)

  function update() {
    submit.disabled = !selected.size
    submit.textContent = '导入所选（' + selected.size + '）'
  }
  return { selected, drag, update }
}

export function localGrid(host: HTMLElement, files: File[], upload?: (files: File[]) => void) {
  const search = element('input')
  search.type = 'search'
  search.placeholder = '搜索本地素材'
  search.setAttribute('aria-label', search.placeholder)
  const type = element('select')
  type.setAttribute('aria-label', '本地素材类型')
  for (const label of ['全部', '图片', '视频', '其他']) type.add(new Option(label))
  const summary = element('span')
  const list = element('div')
  list.className = 'cy-local-grid'
  const tools = element('div')
  tools.append(search, type, summary)
  const { selected, drag, update } = selectionTools(tools, upload)
  host.append(tools, list)
  const urls: string[] = []
  function release() {
    for (const url of urls.splice(0)) URL.revokeObjectURL(url)
  }
  let offset = 0
  const previous = button('上一页', () => {
    offset -= 12
    render()
  })
  const next = button('下一页', () => {
    offset += 12
    render()
  })
  tools.append(previous, next)
  function render() {
    release()
    const query = search.value.trim().toLowerCase()
    const visible = files.filter(
      (file) =>
        pathOf(file).toLowerCase().includes(query) && (!type.selectedIndex || kind(file) === type.value),
    )
    summary.textContent = visible.length + ' 项'
    previous.hidden = offset === 0
    next.hidden = offset + 12 >= visible.length
    list.replaceChildren(
      ...visible.slice(offset, offset + 12).map((file) => tile(file, urls, selected, update, drag)),
    )
    if (!visible.length) list.textContent = '没有匹配的本地文件'
    update()
  }
  search.oninput = type.onchange = () => {
    offset = 0
    render()
  }
  render()
  return {
    release,
    clear() {
      selected.clear()
      render()
    },
  }
}
