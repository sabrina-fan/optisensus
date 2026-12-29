import { useLayoutEffect, useRef } from 'react'

const controls =
  'a[href],button,select,input,textarea,summary,video[controls],audio[controls],[contenteditable=true]'

// 目录、页内工具和非模态抽屉共用一组表单。只让当前视口内的工具参与 Tab 顺序，
// 保留锚点、程序化聚焦以及控件已有的 tabIndex。
function update(panel: Element, active: boolean) {
  if (active) {
    for (const item of panel.querySelectorAll('[data-jm-skip-tab]')) {
      item.removeAttribute('tabindex')
      item.removeAttribute('data-jm-skip-tab')
    }
    return
  }
  for (const item of panel.querySelectorAll(controls)) {
    if (item.hasAttribute('tabindex')) continue
    item.setAttribute('tabindex', '-1')
    item.setAttribute('data-jm-skip-tab', '')
  }
}

export function useToolTabOrder(drawer: string | undefined) {
  const shelf = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const node = shelf.current
    if (!node) return
    const sync = () => {
      const index = drawer ? -1 : Math.round(node.scrollLeft / node.clientWidth)
      Array.from(node.children).forEach((panel, i) =>
        update(panel, drawer ? panel.id === 'jm-' + drawer : i === index),
      )
    }
    sync()
    const observer = new MutationObserver((changes) => {
      if (changes.some((change) => Array.from(change.addedNodes).some((child) => child instanceof Element)))
        sync()
    })
    observer.observe(node, { childList: true, subtree: true })
    node.addEventListener('scroll', sync)
    return () => {
      observer.disconnect()
      node.removeEventListener('scroll', sync)
    }
  }, [drawer])
  return shelf
}
