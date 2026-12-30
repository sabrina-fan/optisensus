import { assetCatalog } from '../../lib/business-api/shared.ts'
import {
  accountKey,
  loadCandidate,
  pickAsset,
  restriction,
  type PickerTarget,
  type PickedAsset,
  type Shelf,
} from '../../lib/asset-picker.ts'
import type { CatalogEntry } from '../../lib/asset-catalog-types.ts'
import './AssetPicker.css'

function make<K extends keyof HTMLElementTagNameMap>(tag: K, text = '') {
  const node = document.createElement(tag)
  node.textContent = text
  return node
}
function action(text: string, run: () => void) {
  const node = make('button', text)
  node.type = 'button'
  node.onclick = run
  return node
}

type Options = {
  host?: HTMLElement
  target: PickerTarget
  apply: (asset: PickedAsset) => void
}

function showMedia(entry: CatalogEntry, url: string) {
  const media = entry.kind === 'image' ? make('img') : entry.kind === 'audio' ? make('audio') : make('video')
  media.setAttribute('aria-label', entry.title)
  if (media instanceof HTMLMediaElement) media.controls = true
  media.onerror = () => media.replaceWith(make('span', '无法预览此格式'))
  media.src = url
  return media
}

class Dialog {
  readonly root = make('dialog')
  readonly tools = make('fieldset')
  readonly search = make('input')
  readonly results = make('div')
  readonly detail = make('section')
  readonly message = make('output')
  readonly controller = new AbortController()
  readonly signal = this.controller.signal
  readonly intent = assetCatalog.createIntent()
  readonly options: Options
  shelf: Shelf = 'private'
  items: CatalogEntry[] = []
  expiry: number | undefined

  constructor(options: Options) {
    this.options = options
    this.root.className = 'os-asset-picker'
    this.root.setAttribute('aria-label', '从素材库选用')
    const heading = make('header')
    heading.append(
      make('strong', '从素材库选用'),
      action('关闭', () => this.dispose()),
    )
    const bar = make('nav')
    this.search.type = 'search'
    this.search.placeholder = '搜索名称、分类或标签'
    this.search.setAttribute('aria-label', '搜索库内素材')
    this.search.oninput = () => this.render()
    bar.append(
      action('个人库', () => this.load('private')),
      action('公共库', () => this.load('public')),
      this.search,
      action('刷新', () => this.load(this.shelf)),
    )
    const panes = make('div')
    panes.append(this.results, this.detail)
    this.tools.append(bar, panes)
    this.root.append(heading, this.tools, this.message)
    this.root.oncancel = this.root.onclose = () => this.dispose()
    window.addEventListener('pagehide', () => this.dispose(), { signal: this.signal })
    window.addEventListener('focus', () => void this.verify(), { signal: this.signal })
    document.addEventListener(
      'visibilitychange',
      () => {
        if (!document.hidden) void this.verify()
      },
      { signal: this.signal },
    )
  }

  clearPreview() {
    window.clearTimeout(this.expiry)
    this.detail.replaceChildren()
  }
  dispose() {
    if (this.signal.aborted) return
    this.controller.abort()
    this.clearPreview()
    this.root.close()
    this.root.remove()
  }
  async verify() {
    if (this.signal.aborted) return false
    if ((await accountKey(this.signal).catch(() => null)) !== this.options.target.account) this.dispose()
    return !this.signal.aborted
  }
  async run<T>(operation: () => Promise<T>, render: (value: T) => void) {
    if (this.tools.disabled || this.signal.aborted) return
    this.tools.disabled = true
    this.message.textContent = '正在核对素材与权限…'
    try {
      if (!(await this.verify())) return
      const value = await operation()
      if (!(await this.verify())) return
      this.message.textContent = ''
      render(value)
    } catch (error) {
      if (await this.verify())
        this.message.textContent = error instanceof Error ? error.message : '操作失败，请重试'
    } finally {
      this.tools.disabled = false
    }
  }
  load(shelf: Shelf) {
    this.shelf = shelf
    this.items = []
    this.search.value = ''
    this.results.replaceChildren()
    this.clearPreview()
    const tabs = this.tools.querySelectorAll('nav button')
    tabs[0]?.setAttribute('aria-pressed', String(shelf === 'private'))
    tabs[1]?.setAttribute('aria-pressed', String(shelf === 'public'))
    const { target } = this.options
    void this.run(
      async () => {
        const result = await assetCatalog.list(target.workspaceId, target.workbench, this.signal, shelf)
        if (!result.ok) throw new Error(result.message)
        return result.data.entries
      },
      (entries) => {
        this.items = entries
        this.render()
      },
    )
  }
  render() {
    this.clearPreview()
    const items = assetCatalog.filterEntries(this.items, this.search.value)
    this.results.replaceChildren()
    if (!items.length) this.results.textContent = this.search.value ? '没有匹配的素材' : '暂无素材'
    for (const item of items) {
      const choose = action(item.title, () => {
        this.clearPreview()
        void this.run(
          () => loadCandidate(this.options.target, item, this.signal),
          (entry) => this.inspect(entry),
        )
      })
      choose.append(make('small', assetCatalog.describeEntry(item)))
      this.results.append(choose)
    }
  }
  inspect(entry: CatalogEntry) {
    const { target, apply } = this.options
    const reason = restriction(target, entry)
    const box = make('div')
    const use = action('选用此版本', () => {
      void this.run(
        () => pickAsset(target, entry, this.intent, this.signal),
        (picked) => {
          apply(picked)
          this.dispose()
        },
      )
    })
    use.disabled = !!reason
    const actions = make('footer')
    if (entry.rights?.download && entry.version && entry.kind !== 'model') {
      actions.append(action('预览', () => this.preview(entry, box)))
    }
    actions.append(use)
    this.detail.replaceChildren(
      make('strong', entry.title),
      make('small', entry.description || entry.category || ''),
      make('small', entry.version ? '版本 ' + entry.version : '旧条目'),
      box,
      make('p', reason || '仅限项目引用，不授予人物或生成权限。'),
      actions,
    )
  }
  preview(entry: CatalogEntry, box: HTMLElement) {
    const { target } = this.options
    void this.run(
      async () => {
        const result = await assetCatalog.read(
          { workspaceId: target.workspaceId, workbench: target.workbench },
          entry.id,
          crypto.randomUUID(),
          this.signal,
        )
        if (!result.ok) throw new Error(result.message)
        return result.data
      },
      ({ url, expiresAt }) => {
        const ttl = Date.parse(expiresAt) - Date.now()
        if (!(ttl > 0)) throw new Error('预览授权已过期，请重新预览')
        box.replaceChildren(showMedia(entry, url))
        window.clearTimeout(this.expiry)
        this.expiry = window.setTimeout(() => box.replaceChildren(make('span', '预览已过期')), ttl)
      },
    )
  }
}
export function showPicker(options: Options) {
  const dialog = new Dialog(options)
  ;(options.host ?? document.body).append(dialog.root)
  dialog.root.showModal()
  dialog.load('private')
  return () => dialog.dispose()
}
