import { uploadQueue, type RowView } from './queue.ts'
import type { Scope } from './client.ts'
import { formatBytes } from '../delivery-model.ts'

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '') {
  const node = document.createElement(tag)
  node.textContent = text
  return node
}

function button(label: string, click: () => void) {
  const node = element('button', label)
  node.type = 'button'
  node.onclick = click
  return node
}

function createRow(list: HTMLElement, file: File): RowView {
  const row = element('li')
  const title = element('strong', file.name)
  const size = element('small', formatBytes(file.size))
  const info = element('div')
  const status = element('span')
  status.setAttribute('aria-live', 'polite')
  const progress = element('progress')
  progress.setAttribute('aria-label', file.name + ' 上传进度')
  progress.hidden = true
  const actions = element('div')
  info.append(title, size, status, progress)
  row.append(info, actions)
  list.append(row)
  return {
    status(text, error = false) {
      progress.hidden = true
      status.textContent = text
      row.dataset.error = String(error)
    },
    progress(sent, total) {
      progress.max = total
      progress.value = sent
      progress.hidden = false
      status.textContent =
        sent === total ? '正在确认项目版本…' : '已上传 ' + Math.floor((sent / total) * 100) + '%'
    },
    action(label, run) {
      actions.replaceChildren()
      if (label && run) actions.append(button(label, run))
    },
  }
}

function picker(add: (files: File[]) => void) {
  const zone = element('div')
  zone.className = 'intake-picker'
  zone.tabIndex = 0
  zone.setAttribute('role', 'group')
  zone.setAttribute('aria-label', '上传到当前项目')
  const input = element('input')
  input.type = 'file'
  input.multiple = true
  input.accept = 'image/*,audio/*,video/*'
  input.hidden = true
  input.onchange = () => {
    const files = Array.from(input.files ?? [])
    input.value = ''
    add(files)
  }
  const pick = button('选择文件', () => input.click())
  const info = element('div')
  info.append(element('strong', '上传到当前项目'), element('small', '拖入图片、视频或音频，或在此粘贴图片'))
  zone.append(info, pick, input)
  zone.ondragover = (event) => {
    event.preventDefault()
    zone.dataset.over = 'true'
  }
  zone.ondragleave = () => delete zone.dataset.over
  zone.ondrop = (event) => {
    event.preventDefault()
    delete zone.dataset.over
    add(Array.from(event.dataTransfer?.files ?? []))
  }
  zone.onpaste = (event) => {
    const data = event.clipboardData
    if (!data || data.getData('text/plain')) return
    const files = Array.from(data.files).filter((file) => file.type.startsWith('image/'))
    if (!files.length) return
    event.preventDefault()
    add(files)
  }
  return zone
}

export function mountFileIntake(root: HTMLElement, scope: Scope, onSaved: () => void) {
  const controller = new AbortController()
  const panel = element('div')
  panel.className = 'file-intake'
  const list = element('ul')
  list.setAttribute('aria-label', '上传文件')
  const enqueue = uploadQueue(scope, controller.signal, onSaved)
  panel.append(
    picker((files) => {
      for (const file of files) enqueue(file, createRow(list, file))
    }),
    list,
  )
  root.replaceChildren(panel)
  return () => {
    controller.abort()
    panel.remove()
  }
}
