import { spawn } from 'node:child_process'

type CommandResult = { readonly code: number; readonly stdout: Buffer; readonly stderr: string }
type CommandInput = { readonly command: string; readonly args: readonly string[]; readonly stdin?: Buffer }

export function runCommand(input: CommandInput, timeoutMs = 30_000): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(input.command, input.args, { stdio: ['pipe', 'pipe', 'pipe'] })
    const stdout: Buffer[] = []
    const stderr: Buffer[] = []
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error(`${input.command} 超时`))
    }, timeoutMs)
    child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk))
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({
        code: code ?? -1,
        stdout: Buffer.concat(stdout),
        stderr: Buffer.concat(stderr).toString('utf8'),
      })
    })
    if (input.stdin !== undefined) child.stdin.end(input.stdin)
    else child.stdin.end()
  })
}
