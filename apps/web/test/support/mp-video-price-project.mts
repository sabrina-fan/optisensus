import { decimalFromMicros } from '../../lib/cny.ts'
import { seedLProfile } from '../../../api/test/support/mp-005-l-fixtures.mts'
import { startWebServices, type WebServices } from './identity-web-services.mts'
import { startWebPlatformCombined } from './web-platform-combined.mts'
import { withJmBill, type Bill } from './jm-cny-gateway.mts'
import { configureWebModelBudget } from './model-budget-web-api.mts'
import {
  permissionApiRequest,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  createProject,
} from './permissions-web-api.mts'

export const profileKey = 'video-async'
const model = 'vendor-l-video-async-v1'
export const bill: Bill = { unknown: true, confirmed: false, priceVersion: 'jm-web-v1', submitted: [] }
export function price(source: 'provider' | 'admin' | 'unknown', estimate: string | null) {
  bill.quoteVersion = 'price-' + source + '-' + estimate
  bill.priceVersion = bill.quoteVersion
  bill.prices = { '720p': { source, estimate, charge: '3.250000' } }
}

export function startPricing() {
  return startWebServices(
    { modelUsage: true },
    {
      async platform(options) {
        const base = await startWebPlatformCombined(options)
        try {
          const gateway = await withJmBill(base, bill)
          return { ...base, url: gateway.url, close: () => gateway.close() }
        } catch (error) {
          await base.close()
          throw error
        }
      },
    },
  )
}

export async function project(services: WebServices, workbench: 'ic' | 'cy', terminal: string) {
  const { apiBase, modelSimulator } = services
  const email = 'price-' + workbench + '-' + terminal + '@example.test'
  const owner = await createSessionAccount(apiBase, email, '合成视频验收用户')
  const workspaceId = await createWorkspace(apiBase, email, '合成计价空间')
  const ns = await grantEntitlement(apiBase, owner.cookie, workspaceId, workbench)
  const { id } = await createProject(apiBase, owner.cookie, workspaceId, workbench, '合成项目')
  seedLProfile(modelSimulator, ns, {
    profileKey,
    modelId: model,
    purpose: 'media.generate',
    capabilities: ['generation.video'],
    parameters: {
      aspectRatio: { type: 'enum', required: false, enum: ['16:9'], default: '16:9' },
      prompt: { type: 'string', required: true, minLength: 1, maxLength: 400 },
    },
    generation: {
      kinds: ['video'],
      resolutions: ['720p'],
      aspectRatios: ['16:9'],
      maxCount: 1,
      referenceRoles: [],
      maxReferences: 0,
      workflows: [],
    },
  })
  bill.confirmed = false
  bill.refund = null
  bill.orderKey = (subject) => modelSimulator.invocation(ns, subject)?.idempotencyKey
  const estimateAmount = 100
  const fund = (budgetModel = model) =>
    configureWebModelBudget(apiBase, owner, {
      workspaceId,
      workbench,
      operation: 'media.generate',
      model: budgetModel,
      limitAmountCny: { currency: 'CNY', amount: '1.000000' },
      terms: [
        {
          unit: 'provider_fee_micros',
          estimateAmount,
          estimateAmountCny: { currency: 'CNY', amount: decimalFromMicros(BigInt(estimateAmount)) },
        },
        { unit: 'compute_ms', estimateAmount: 50 },
      ],
    })
  return {
    email,
    ns,
    fund,
    usage: () => readUsage(apiBase, workspaceId, workbench, owner.cookie),
    url:
      services.webBase + '/workbench/' + workbench + '/projects/' + id + '/video?workspaceId=' + workspaceId,
  }
}

async function readUsage(apiBase: string, workspaceId: string, workbench: string, cookie: string) {
  const r = await permissionApiRequest(
    apiBase,
    '/v1/workbench/workspaces/' + workspaceId + '/workbenches/' + workbench + '/usage/summary',
    { cookie: cookie },
  )
  if (r.status !== 200) throw new Error('用量查询失败 ' + r.status)
  return r.body as import('../../../api/test/support/budgeted-call-http-fixtures.mts').SummaryView
}
