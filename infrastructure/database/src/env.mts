const KEPT = [
  'PATH',
  'HOME',
  'TMPDIR',
  'TMP',
  'TEMP',
  'USER',
  'LANG',
  'LC_ALL',
  'DOCKER_CONFIG',
  'XDG_CONFIG_HOME',
  'PROGRAMFILES',
] as const

type NodeEnvironment = 'development' | 'production' | 'test'

function nodeEnvironment(value: string | undefined): NodeEnvironment {
  return value === 'development' || value === 'test' ? value : 'production'
}

export function sanitizedEnv(
  overrides: Readonly<Record<string, string | undefined>> = {},
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: nodeEnvironment(overrides.NODE_ENV ?? process.env.NODE_ENV),
  }
  for (const key of KEPT) {
    const value = process.env[key]
    if (value !== undefined) env[key] = value
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (key === 'NODE_ENV' || value === undefined) continue
    env[key] = value
  }
  return env
}
