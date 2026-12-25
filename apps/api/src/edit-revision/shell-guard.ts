import { EditRevisionError } from './errors.ts'

export const FORBIDDEN_PATCH_KEYS = new Set([
  'command',
  'cmd',
  'shell',
  'script',
  'code',
  'exec',
  'bash',
  'sh',
  'zsh',
  'powershell',
  'pwsh',
  'child_process',
  'filePath',
  'filepath',
  'path',
  'cwd',
  'env',
  'args',
  'argv',
  'tsx',
  'jsx',
  'eval',
  'stdout',
  'stderr',
  'raw',
])

export const FORBIDDEN_OPS = new Set([
  'shell',
  'run_shell',
  'run_command',
  'exec',
  'bash',
  'sh',
  'powershell',
  'write_file',
  'delete_file',
  'patch_code',
  'edit_source',
  'eval',
  'spawn',
  'ffmpeg',
])

const SHELL_PATTERNS: readonly { pattern: RegExp; reason: string }[] = [
  { pattern: /\$\([^)]+\)/u, reason: '包含命令替换语法 $(...)' },
  { pattern: /`[^`\n]+`/u, reason: '包含反引号命令执行语法' },
  {
    pattern: /\b(?:bash|sh|zsh|cmd(?:\.exe)?|powershell|pwsh)\s+(?:-c|-command|\/c)\b/iu,
    reason: '包含 Shell 调用指令',
  },
  {
    pattern: /\b(?:rm\s+-rf|sudo\s+|chmod\s+|chown\s+|curl\s+|wget\s+|nc\s+-|cat\s+\/etc\/)\b/iu,
    reason: '包含危险系统命令',
  },
  {
    pattern: /\b(?:child_process|execSync|spawnSync|process\.env|require\s*\(|eval\s*\(|new\s+Function)\b/iu,
    reason: '包含任意代码执行模式',
  },
  { pattern: /\bffmpeg\s+-/iu, reason: '包含直接 FFmpeg 命令行调用' },
  {
    pattern: /(?:^|[\s"'`])(?:\.\.\/|\.\.\\|\/etc\/|\/bin\/|\/usr\/bin\/|[A-Za-z]:\\Windows\\)/iu,
    reason: '包含路径穿越或系统路径',
  },
]

export type ShellCheck = { forbidden: true; reason: string } | { forbidden: false }

export function detectForbiddenShell(text: string): ShellCheck {
  for (const rule of SHELL_PATTERNS) {
    if (rule.pattern.test(text)) return { forbidden: true, reason: rule.reason }
  }
  return { forbidden: false }
}

export function assertNoForbiddenShellInPrompt(prompt: string): void {
  const checked = detectForbiddenShell(prompt)
  if (checked.forbidden) {
    throw new EditRevisionError(
      'EDIT_REVISION_SHELL_FORBIDDEN',
      `已拒绝任意 Shell 请求（${checked.reason}）；改片仅允许结构化配方补丁。`,
    )
  }
}

function checkRecordKeys(record: Record<string, unknown>): void {
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_PATCH_KEYS.has(key)) {
      throw new EditRevisionError(
        'EDIT_REVISION_SHELL_FORBIDDEN',
        `已拒绝包含受禁字段「${key}」的补丁输出；改片仅允许结构化配方补丁。`,
      )
    }
  }
  if (typeof record.op === 'string' && FORBIDDEN_OPS.has(record.op.toLowerCase())) {
    throw new EditRevisionError(
      'EDIT_REVISION_SHELL_FORBIDDEN',
      `已拒绝受禁操作「${record.op}」；改片仅允许结构化配方补丁。`,
    )
  }
}

export function assertNoForbiddenShellInValue(value: unknown, depth = 0): void {
  if (depth > 16) {
    throw new EditRevisionError('EDIT_REVISION_PATCH_INVALID', '补丁结构嵌套过深')
  }
  if (typeof value === 'string') {
    const checked = detectForbiddenShell(value)
    if (checked.forbidden) {
      throw new EditRevisionError(
        'EDIT_REVISION_SHELL_FORBIDDEN',
        `已拒绝包含 Shell 或危险路径的字段（${checked.reason}）。`,
      )
    }
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) assertNoForbiddenShellInValue(item, depth + 1)
    return
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>
    checkRecordKeys(record)
    for (const entry of Object.values(record)) assertNoForbiddenShellInValue(entry, depth + 1)
  }
}
