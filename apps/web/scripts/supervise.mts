export type SupervisedChild = {
  kill: (signal: NodeJS.Signals) => boolean
  once: (event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void) => unknown
}

export type SuperviseOptions = {
  timeoutMs?: number
  exit?: (code: number) => void
  onSignal?: (handler: (signal: NodeJS.Signals) => void) => void
}

function defaultSignals(handler: (signal: NodeJS.Signals) => void) {
  process.on('SIGTERM', () => handler('SIGTERM'))
  process.on('SIGINT', () => handler('SIGINT'))
}

export function supervise(child: SupervisedChild, options: SuperviseOptions = {}) {
  const timeoutMs = options.timeoutMs ?? 5000
  const exit = options.exit ?? ((code: number) => process.exit(code))
  const register = options.onSignal ?? defaultSignals
  let shuttingDown = false
  let forced = false
  let exited = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const kill = (signal: NodeJS.Signals) => {
    if (!exited) child.kill(signal)
  }
  const handler = (signal: NodeJS.Signals) => {
    if (shuttingDown) {
      forced = true
      kill('SIGKILL')
      return
    }
    shuttingDown = true
    kill(signal)
    timer = setTimeout(() => {
      forced = true
      kill('SIGKILL')
    }, timeoutMs)
    timer.unref()
  }
  register(handler)
  child.once('exit', (code, signal) => {
    exited = true
    if (timer) clearTimeout(timer)
    if (shuttingDown) {
      exit(forced ? 1 : 0)
      return
    }
    exit(code ?? (signal ? 1 : 0))
  })
}
