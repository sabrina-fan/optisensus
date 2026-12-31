import type { WorkbenchDetail } from './workbench-model.ts'
import { workbenchNames } from './workbench-names.ts'
import type { Archive, Preview, Receipt, Client } from './history-import-types.ts'

type Run = <T>(action: (signal: AbortSignal) => Promise<T>, show: (result: T) => void) => Promise<void>
type View = { detail: WorkbenchDetail; api: Client; run: Run }
const formats = {
  ic: '包含 projects.json 的历史工程包，画布清单请在画布列表导入。',
  cy: '包含 project/data.json 的图书工程包。',
  jm: '包含单份 task.json 的口播任务包。',
}
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '') {
  const node = document.createElement(tag)
  node.textContent = text
  return node
}
function button(text: string, click: () => void) {
  const node = el('button', text)
  node.type = 'button'
  node.onclick = click
  return node
}
function link(text: string, href: string) {
  const node = el('a', text)
  node.href = href
  return node
}
function saveReport(lines: string[]) {
  const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }))
  const a = link('下载', url)
  a.download = '历史工程报告.txt'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function list(lines: string[]) {
  const ul = el('ul')
  for (const line of lines) ul.append(el('li', line))
  return ul
}
function showPreview(report: HTMLElement, p: Preview) {
  const summary = p.projects.length + ' 个工程 · ' + p.files + ' 份媒体 · ' + p.references + ' 条引用'
  report.replaceChildren(
    el('h2', p.ready ? '预检通过' : '未通过预检'),
    el('p', p.format + '　' + summary),
    list(p.projects),
  )
  if (p.issues.length) report.append(el('h3', '检查明细'), list(p.issues))
  if (!p.ready) report.append(el('p', '请修复原包副本后重新预检。'))
  report.append(
    button('下载预检报告', () => saveReport([p.format, summary, p.sha, ...p.projects, ...p.issues])),
  )
}
function readFile(file: File): Promise<Archive> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') return reject(new Error('文件不可读'))
      resolve({ fileName: file.name, archiveBase64: reader.result.slice(reader.result.indexOf(',') + 1) })
    }
    reader.onerror = () => reject(new Error('文件读取失败'))
    reader.readAsDataURL(file)
  })
}
function showRecord(report: HTMLElement, detail: WorkbenchDetail, item: Receipt) {
  const { workspace, workbench } = detail
  const tool = { ic: 'image-workflows', cy: 'editor', jm: 'narration' }[workbench]
  const destination =
    '/workbench/' +
    workbench +
    '/projects/' +
    encodeURIComponent(item.projectId) +
    '/' +
    tool +
    '?workspaceId=' +
    encodeURIComponent(workspace.id)
  const source = '来源 ' + item.source + ' · ' + item.version
  const media = el('details')
  media.append(el('summary', '媒体引用（' + item.media.length + '）'), list(item.media))
  const block = el('section')
  block.append(
    el('h3', item.name),
    el('p', source),
    el('code', item.id),
    el('p', new Date(item.createdAt).toLocaleString()),
    media,
    link('打开工程', destination),
    button('下载导入报告', () =>
      saveReport([item.name, source, item.id, item.projectId, item.createdAt, ...item.media]),
    ),
  )
  report.append(block)
}
function controls(root: HTMLElement, detail: WorkbenchDetail) {
  const { workbench, workspace } = detail
  const intro = el('header')
  intro.append(
    link(
      '‹ 返回' + workbenchNames[workbench],
      '/workbench/' + workbench + '?workspaceId=' + encodeURIComponent(workspace.id),
    ),
    el('small', workspace.name),
  )
  const files = el('fieldset')
  const file = el('input')
  file.type = 'file'
  file.accept = '.zip,application/zip'
  file.setAttribute('aria-label', '历史工程包')
  const pre = button('开始预检', () => {})
  const commit = button('确认导入', () => {})
  pre.disabled = true
  commit.hidden = true
  files.append(
    el('legend', '选择 ZIP 工程包'),
    el('p', formats[workbench]),
    file,
    el('p', '最大 64 MiB。预检不会创建工程，导入时排除账号数据。'),
    pre,
    commit,
  )
  const lookup = el('fieldset')
  const id = el('input')
  id.placeholder = '输入导入记录编号'
  id.setAttribute('aria-label', '导入记录编号')
  const read = button('查看导入记录', () => {})
  lookup.append(el('legend', '回查记录'), id, read)
  const status = el('p')
  status.role = 'status'
  const report = el('article')
  root.replaceChildren(
    intro,
    el('h1', '导入历史工程'),
    detail.canWrite ? files : el('p', '当前仅可查看导入记录。'),
    status,
    report,
    lookup,
  )
  return { file, pre, commit, id, read, status, report, files, lookup }
}
type Controls = ReturnType<typeof controls>
function job(ui: Controls, run: Run) {
  return async function execute<T>(
    label: string,
    action: (signal: AbortSignal) => Promise<T>,
    show: (result: T) => void,
  ) {
    if (ui.files.disabled) return
    ui.files.disabled = ui.lookup.disabled = true
    ui.status.textContent = label + '中…'
    let completed: { data: T } | undefined
    try {
      await run(
        async (signal) => {
          try {
            return { ok: true as const, data: await action(signal) }
          } catch {
            return { ok: false as const }
          }
        },
        (result) => {
          if (result.ok) completed = result
          else ui.status.textContent = label + '未取得完整回执。请重试同一操作，重复确认不会多建工程。'
        },
      )
    } finally {
      ui.files.disabled = ui.lookup.disabled = false
    }
    if (completed) show(completed.data)
  }
}
function records(ui: Controls, view: View, execute: ReturnType<typeof job>) {
  const { detail, api } = view
  const scope = { workspaceId: detail.workspace.id, workbench: detail.workbench }
  const load = (ids: string[], message: string) => {
    ui.report.replaceChildren()
    ui.id.value = ids[0] ?? ''
    history.replaceState(history.state, '', '#' + ids.join(','))
    void execute(
      '读取导入记录',
      async (signal) => {
        const results: Awaited<ReturnType<Client['getImport']>>[] = []
        for (const id of ids) results.push(await api.getImport(scope, id, signal))
        return results
      },
      (results) => {
        ui.status.textContent = message
        for (const entry of results) {
          if ('record' in entry) showRecord(ui.report, detail, entry.record)
          else ui.report.append(el('p', entry.error))
        }
        ui.report.append(button('重新读取记录', () => load(ids, '已回查记录')))
      },
    )
  }
  return load
}
function bindFile(ui: Controls, clear: () => void) {
  function reset() {
    clear()
    ui.commit.hidden = true
    ui.report.replaceChildren()
    ui.status.textContent = ''
    ui.id.value = ''
    history.replaceState(history.state, '', location.pathname + location.search)
  }
  ui.file.onchange = () => {
    reset()
    const file = ui.file.files?.[0]
    ui.pre.disabled = !file || !file.size || file.size > 64 * 1024 * 1024
    if (file && ui.pre.disabled) ui.status.textContent = '请选用非空且不超过 64 MiB 的 ZIP 工程包。'
  }
  return reset
}
function uploader(
  ui: Controls,
  view: View,
  execute: ReturnType<typeof job>,
  load: ReturnType<typeof records>,
) {
  const { api, detail } = view
  const scope = { workspaceId: detail.workspace.id, workbench: detail.workbench }
  let checked: { archive: Archive; preview: Preview } | undefined
  const reset = bindFile(ui, () => {
    checked = undefined
  })
  ui.pre.onclick = () => {
    const file = ui.file.files?.[0]
    if (!file) return
    reset()
    void execute(
      '预检',
      async (signal) => {
        const archive = await readFile(file)
        return { archive, result: await api.preflight(scope, archive, signal) }
      },
      ({ archive, result }) => {
        if ('error' in result) {
          ui.status.textContent = result.error
          return
        }
        showPreview(ui.report, result.preview)
        ui.status.textContent = result.preview.ready ? '请核对报告后确认导入。' : '未创建工程。'
        if (!result.preview.ready) return
        checked = { archive, preview: result.preview }
        ui.commit.hidden = false
      },
    )
  }
  ui.commit.onclick = () => {
    if (!checked) return
    const { archive, preview } = checked
    void execute(
      '确认导入',
      (signal) => api.confirm(scope, archive, preview, signal),
      (result) => {
        if ('error' in result) {
          ui.status.textContent = result.error + '。请核实后重试同一预检。'
          return
        }
        reset()
        ui.file.value = ''
        ui.pre.disabled = true
        const ids = result.imports.map((r) => r.id)
        load(ids, result.reused ? '已找到原导入记录' : '导入成功')
      },
    )
  }
  return reset
}
export function mountHistoryImport(root: HTMLElement, view: View) {
  const ui = controls(root, view.detail)
  const execute = job(ui, view.run)
  const load = records(ui, view, execute)
  const reset = uploader(ui, view, execute, load)
  ui.read.onclick = () => {
    const id = ui.id.value.trim()
    if (!/^imp_[a-zA-Z0-9_-]{1,100}$/u.test(id)) {
      ui.status.textContent = '请输入有效的导入记录编号。'
      return
    }
    reset()
    load([id], '已回查记录')
  }
  const ids = location.hash.slice(1).split(',')
  if (ids.length <= 100 && ids.every((id) => /^imp_[a-zA-Z0-9_-]{1,100}$/u.test(id))) load(ids, '已回查记录')
}
