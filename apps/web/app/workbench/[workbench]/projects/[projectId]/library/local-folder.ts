import { button, element, localGrid } from './local-folder-grid.ts'
import { directoryStore, pickDirectory, scan, type FolderHandle } from './local-folder-source.ts'
import {
  buildUploadPlan,
  compareLocalFiles,
  fillCategories,
  initialSelection,
  performUpload,
} from './local-selection-model.ts'

type Options = {
  base: string
  account: string | undefined
  styles?: Readonly<Record<string, string>>
  writable: boolean
  settings: () => { purpose: string; bookId: string }
  refresh: () => Promise<void>
  reset: () => void
  compare?: (files: File[]) => Promise<void>
  busy?: (active: boolean) => void
}

async function importFiles(options: Options, files: File[], signal: AbortSignal) {
  const { purpose, bookId } = options.settings()
  const { manifest, result } = await compareLocalFiles(options.base, files)
  signal.throwIfAborted()
  if (result.ignored.length) throw new Error('有文件不可导入，请重新选择')
  const selected = initialSelection(result.files)
  if (!selected.size) return '项目已包含所选素材'
  const plan = buildUploadPlan({
    manifest,
    comparison: result,
    selected,
    categories: fillCategories({}, result.files),
    bookId,
  })
  if (!plan.ok) throw new Error(plan.error)
  const outcome = await performUpload({
    base: options.base,
    plan: plan.value,
    purpose,
    manifest,
    onItemsChanged: options.refresh,
    isCurrent: () => !signal.aborted,
  })
  return '已导入 ' + (outcome?.uploaded ?? 0) + ' 项'
}

function picker(folder: boolean, choose: (files: File[]) => void, styles: Options['styles']) {
  const input = element('input')
  input.type = 'file'
  input.multiple = true
  input.dataset.testid = folder ? 'library-folder-input' : 'library-file-input'
  if (folder) input.setAttribute('webkitdirectory', '')
  input.onchange = () => {
    const files = Array.from(input.files ?? [])
    input.value = ''
    if (files.length) choose(files)
  }
  const label = element('label', folder ? '选择文件夹' : '选择文件')
  label.className = styles?.fileButton ?? ''
  input.className = styles?.fileInput ?? ''
  label.append(input)
  return label
}

function cancelled(error: unknown) {
  return error instanceof DOMException && error.name === 'AbortError'
}

async function authorize(source: FolderHandle, connect: boolean) {
  if (!connect && (await source.requestPermission()) !== 'granted') throw new Error()
}

class FolderBrowser {
  readonly lifetime = new AbortController()
  readonly signal = this.lifetime.signal
  readonly panel = element('fieldset')
  readonly status = element('output')
  readonly grid = element('div')
  readonly pick = pickDirectory(window)
  readonly rescan = button('重新扫描', () => void this.run(() => this.read(false)))
  readonly unlink = button(
    '解除连接',
    () =>
      void this.run(async () => {
        this.handle = undefined
        this.show([])
        this.status.textContent = '已解除连接，原文件和项目素材均保留。'
        await this.remember(null)
      }),
  )
  readonly compare = button(
    '发送全部清单比对',
    () =>
      void this.run(async () => {
        await this.options.compare?.(this.files)
      }),
  )
  readonly key: string | undefined
  readonly options: Options
  handle: FolderHandle | undefined
  view: ReturnType<typeof localGrid> | undefined
  files: File[] = []
  touched = false

  constructor(options: Options) {
    this.options = options
    this.key = options.account && options.account + ':' + options.base
    this.panel.className = 'cy-local'
    const tools = element('div')
    this.compare.dataset.testid = 'local-compare'
    const choose = (items: File[]) =>
      void this.run(async () => {
        const previous = this.handle
        this.handle = undefined
        this.show(items)
        if (previous) await this.remember(null)
      })
    tools.className = options.styles?.toolbar ?? ''
    tools.append(picker(false, choose, options.styles), picker(true, choose, options.styles))
    if (this.pick) tools.append(button('连接文件夹', () => void this.run(() => this.read(true))))
    tools.append(this.rescan, this.unlink, this.compare, this.status)
    this.panel.append(tools, this.grid)
    this.unlink.hidden = this.rescan.hidden = this.compare.hidden = true
    if (this.key && this.pick)
      void directoryStore(this.key)
        .then((saved) => {
          if (!saved || this.touched || this.signal.aborted) return
          this.handle = saved
          this.rescan.hidden = this.unlink.hidden = false
          this.status.textContent = '已记住文件夹，重新扫描以查看。'
        })
        .catch(() => undefined)
  }
  show(items: File[]) {
    this.options.reset()
    this.view?.release()
    this.grid.replaceChildren()
    this.files = items
    this.compare.hidden = !items.length || !this.options.compare
    this.unlink.hidden = !items.length && !this.handle
    this.rescan.hidden = !this.handle
    this.status.textContent = items.length
      ? this.options.writable
        ? '本机预览 · 导入仅发送所选文件'
        : '仅在本机预览'
      : ''
    if (items.length)
      this.view = localGrid(
        this.grid,
        items,
        this.options.writable ? (items) => this.upload(items) : undefined,
      )
    else this.view = undefined
  }

  async run(action: () => Promise<void>) {
    if (this.panel.disabled || this.signal.aborted) return
    this.touched = true
    this.panel.disabled = true
    this.options.busy?.(true)
    try {
      await action()
    } finally {
      this.panel.disabled = false
      if (!this.signal.aborted) this.options.busy?.(false)
    }
  }

  upload(items: File[]) {
    void this.run(async () => {
      this.options.reset()
      this.status.textContent = '正在导入…'
      try {
        this.status.textContent = await importFiles(this.options, items, this.signal)
        this.view?.clear()
      } catch (problem) {
        if (this.signal.aborted) return
        this.status.textContent = problem instanceof Error ? problem.message + '，请重试' : '导入失败，请重试'
        await this.options.refresh().catch(() => undefined)
      }
    })
  }

  async remember(value: FolderHandle | null) {
    if (!this.key) return
    try {
      await directoryStore(this.key, value)
    } catch {
      this.status.textContent = value ? '仅本次连接，下次请重新选择。' : '无法清除连接记录，请重试。'
      if (!value) this.unlink.hidden = false
    }
  }

  async read(connect: boolean) {
    try {
      const source = connect ? await this.pick?.() : this.handle
      if (!source || this.signal.aborted) return
      await authorize(source, connect)
      this.handle = source
      this.show([])
      this.status.textContent = '正在本机扫描…'
      const items = await scan(source, this.signal)
      this.signal.throwIfAborted()
      this.show(items)
      if (!items.length) this.status.textContent = '文件夹为空'
      if (connect) await this.remember(source)
    } catch (error) {
      if (this.signal.aborted || cancelled(error)) return
      this.show([])
      this.status.textContent = '无法读取文件夹，请重新授权或用普通选择。'
      this.rescan.textContent = '重新授权'
      return
    }
    this.rescan.textContent = '重新扫描'
  }
}

export function mountFolder(host: HTMLElement, options: Options) {
  const browser = new FolderBrowser(options)
  host.replaceChildren(browser.panel)
  return () => {
    browser.lifetime.abort()
    browser.view?.release()
    host.replaceChildren()
  }
}
