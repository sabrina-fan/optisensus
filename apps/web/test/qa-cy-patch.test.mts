import { test } from 'node:test'
import { writeQaReport } from './support/qa-cy-evidence.mts'
import { localStackModelLabel, localStackStorageLabel } from './support/qa-cy-local-stack.mts'
import { runPatchAcceptance } from './support/qa-cy-patch-flow.mts'
import { startQaCyServices } from './support/qa-cy-web-services.mts'

test(
  'QA-CY 批注补丁与撤销全链路：真实平台模型调用、替换素材、旧审批失效与本地 COS 落盘',
  { timeout: 600000 },
  async () => {
    const services = await startQaCyServices('QA-CY 批注补丁与撤销')
    try {
      const result = await runPatchAcceptance(services)
      const cleanup = await services.close()
      await writeQaReport('patch-report.json', {
        environment: {
          platform: process.platform,
          node: process.version,
          api: services.apiBase,
          web: services.webBase,
          storage: localStackStorageLabel,
          speechModel: localStackModelLabel,
          runtime: '真实本地 tc-agent-runtime（platform API + media worker + 临时 PostgreSQL/Redis）',
          runId: services.fullStack.runId,
          ports: services.fullStack.ports,
        },
        ...result,
        cleanup,
      })
    } finally {
      await services.close()
    }
  },
)
