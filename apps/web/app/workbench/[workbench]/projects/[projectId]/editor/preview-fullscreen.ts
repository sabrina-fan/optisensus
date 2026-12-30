// Keep the existing media element mounted so playback and overlay clocks stay in sync.
export function attachFullscreen(screen: HTMLElement, button: HTMLButtonElement) {
  let active = false
  let pending = false
  function display(expanded: boolean) {
    active = expanded
    screen.toggleAttribute('data-expanded', expanded)
    button.setAttribute('aria-pressed', String(expanded))
    button.title = expanded ? '退出全屏' : '全屏预览'
    button.setAttribute('aria-label', button.title)
    button.focus({ preventScroll: true })
  }
  function changed() {
    if (document.fullscreenElement === screen) display(true)
    else if (active) display(false)
  }
  async function toggle() {
    if (pending) return
    pending = true
    try {
      if (document.fullscreenElement === screen) {
        await document.exitFullscreen().catch(changed)
      } else if (active) {
        screen.removeAttribute('popover')
        display(false)
      } else {
        try {
          await screen.requestFullscreen()
        } catch {
          if (!screen.isConnected) return
          // The top layer also escapes clipped workspace panels when fullscreen is denied.
          if (typeof screen.showPopover === 'function') {
            screen.popover = 'manual'
            screen.showPopover()
          }
          display(true)
        }
      }
    } finally {
      pending = false
    }
  }
  function escape(event: KeyboardEvent) {
    if (active && event.key === 'Escape') {
      event.preventDefault()
      void toggle()
    }
  }
  const click = () => void toggle()
  button.addEventListener('click', click)
  document.addEventListener('fullscreenchange', changed)
  document.addEventListener('keydown', escape)
  return () => {
    button.removeEventListener('click', click)
    document.removeEventListener('fullscreenchange', changed)
    document.removeEventListener('keydown', escape)
  }
}
