/* UI-002 appearance for the local JM studio. Next owns all controls and data. */
;(() => {
  'use strict'
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) return
  const onStudio = () => /^\/workbench\/jm\/projects\/[^/]+\/narration\/?$/.test(location.pathname)
  const root = '[data-testid="narration-page"][data-workbench="jm"]'
  const editor = '[data-testid="narration-editor"]'
  const stage = '[aria-label="分镜预览"]'
  const cues = '[aria-label="分段台词"]'
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  function revealTool(page, tool) {
    const section =
      tool === 'index'
        ? page.querySelector('#jm-index')
        : page.querySelector('[data-testid="narration-' + tool + '-section"]')
    if (section instanceof HTMLDetailsElement) {
      section.open = true
      section.querySelector('summary')?.focus()
      section.scrollIntoView({ block: 'start' })
      return
    }
    page.querySelector('button[aria-controls="jm-' + tool + '"]:enabled')?.click()
  }

  function pristine(page) {
    const defaults = {
      'task-name': '',
      'task-script': '',
      'task-scene': '',
      'library-select': '',
      'model-select': '',
      'task-kind': 'narration',
      'task-speed': '6.3',
      'task-credit-budget': '600',
      'task-budget': '100',
      'duration-source': 'auto',
      'expected-seconds': '',
    }

    if (!page.querySelector('[data-empty="true"][data-new="true"] input[value="narration"]:checked'))
      return false
    if (
      page.querySelector(
        '[data-testid="narration-draft-status"],[data-testid="narration-notice"],[role="alert"],[data-active="true"]',
      )
    )
      return false
    if (!page.querySelector('#jm-script') || !page.querySelector('[data-testid="narration-task-name"]'))
      return false
    return Object.entries(defaults).every(([key, expected]) => {
      const field = page.querySelector('[data-testid="narration-' + key + '"]')
      return !field || field.value === expected
    })
  }
  function taskButton(page, taskId) {
    const buttons = page.querySelectorAll('button[data-kind="narration"][data-task-id]')
    const matches = [...buttons].filter((button) =>
      taskId
        ? button.dataset.taskId === taskId
        : button.querySelector('strong')?.textContent.trim() === '沙丘之上',
    )
    if (matches.length === 1) return matches[0]
  }
  function entryRequest() {
    const entryURL = location.href
    const hash = location.hash
    const route = /^#open\/([\w-]*)\/([a-z]+)$/.exec(hash)
    if (!onStudio() || (!route && hash !== '#sample')) return
    const [, taskId, tool] = route ?? []
    let opening = Boolean(tool && !taskId)
    const initial = location.pathname + location.search
    const lifetime = new AbortController()
    let timeout
    function finish() {
      lifetime.abort()
      clearTimeout(timeout)
      if (location.hash === hash && location.pathname + location.search === initial) {
        history.replaceState(history.state, '', initial)
      }
    }
    if (
      new URLSearchParams(location.search).has('taskId') ||
      performance.getEntriesByType('navigation')[0]?.type !== 'navigate'
    ) {
      finish()
      return
    }
    for (const event of [
      'pointerdown',
      'keydown',
      'beforeinput',
      'input',
      'change',
      'compositionstart',
      'pagehide',
      'hashchange',
    ]) {
      window.addEventListener(event, finish, { capture: true, signal: lifetime.signal })
    }
    timeout = setTimeout(finish, 15000)
    function revealSelected(page) {
      if (taskId && !page.querySelector('[data-task-id="' + taskId + '"][aria-current="true"]:enabled'))
        return
      finish()
      revealTool(page, tool)
    }
    return function tryOpen(page) {
      if (lifetime.signal.aborted) return
      if (location.href !== entryURL) return finish()
      if (!page || page.querySelector('[data-testid="narration-loading"]')) return
      if (opening) return revealSelected(page)
      const target = taskButton(page, taskId)
      if (!target || target.disabled) return
      if (!pristine(page)) return finish()
      if (tool) opening = true
      else finish()
      target.click()
    }
  }
  const openEntry = entryRequest()
  let sheet
  let frame
  let lastStage
  let lastCue

  // The scenic backdrop is purely decorative. A real scene always takes precedence.
  function update() {
    frame = 0
    if (!onStudio()) return
    const page = document.querySelector(root)
    openEntry?.(page)
    const desk = page?.querySelector(editor)
    const preview = desk?.querySelector(stage)
    if (!preview) {
      lastStage = lastCue = undefined
      return
    }
    if (!sheet) {
      sheet = document.createElement('style')
      sheet.textContent = root + ' { --jm-dune: url("' + window.OptisensusArt.dune + '"); }'
      document.head.append(sheet)
    }
    const selected = desk.querySelector(cues + ' [aria-pressed="true"]')
    updateCaption(preview, selected)
    animateCue(preview, selected)
    lastStage = preview
    lastCue = selected
  }
  function updateCaption(preview, selected) {
    const line = selected?.parentElement.querySelector('[data-testid="jm-preview-line"]')
    const caption = line?.value ?? line?.textContent ?? ''
    if (preview.querySelector('#jm-scene,video,p[data-testid="jm-preview-line"]')) {
      preview.removeAttribute('data-jm-subtitle')
    } else if (preview.dataset.jmSubtitle !== caption) {
      preview.dataset.jmSubtitle = caption
    }
  }
  function animateCue(preview, selected) {
    if (
      lastStage === preview &&
      lastCue?.isConnected &&
      selected &&
      selected !== lastCue &&
      !reduce.matches
    ) {
      selected.parentElement.animate(
        [
          { opacity: 0.72, transform: 'translateX(-3px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 190, easing: 'cubic-bezier(.2,.8,.2,1)' },
      )
    }
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(update)
  }
  // Read after hydration and after task switches. Never move or replace React nodes.
  const observer = new MutationObserver(schedule)
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['aria-pressed', 'data-planned', 'data-testid', 'disabled'],
  })
  document.addEventListener('input', schedule)
  window.addEventListener('pageshow', schedule)
  schedule()

  // Arrow navigation delegates selection to the same buttons as pointer interaction.
  document.addEventListener('keydown', (e) => {
    if (
      !onStudio() ||
      e.defaultPrevented ||
      e.isComposing ||
      ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'].some((key) => e[key])
    )
      return
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    const button = e.target.closest?.(root + ' ' + cues + ' button[aria-pressed]')
    if (!button) return
    const items = [...button.closest(cues).querySelectorAll('button[aria-pressed]:enabled')]
    const i = items.indexOf(button)
    const j = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: items.length - 1 }[e.key]
    if (!items[j]) return
    e.preventDefault()
    items[j].focus({ preventScroll: true })
    items[j].click()
    items[j].scrollIntoView({ block: 'nearest', inline: 'nearest' })
  })
})()
