type ReporterEnv = Record<string, string | undefined>

export function testReporter(env: ReporterEnv = process.env, isTTY = process.stdout.isTTY) {
  const configured = env.OPTISENSUS_TEST_REPORTER
  if (configured === 'dot' || configured === 'spec') return configured
  const ci = /^(?:1|true)$/iu.test(env.CI ?? '')
  return ci || isTTY ? 'spec' : 'dot'
}

export function playwrightReporter(env: ReporterEnv = process.env, isTTY = process.stdout.isTTY) {
  return testReporter(env, isTTY) === 'spec' ? 'list' : 'dot'
}
