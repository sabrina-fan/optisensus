import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { parseVideoQuote, videoFeeText } from '../lib/video-price.ts'
import {
  billingSummary,
  confirmationBodyOf,
} from '../app/workbench/[workbench]/projects/[projectId]/books/studio-creation-model.ts'
import {
  prepareHarness,
  quotePayload,
  resultPayload,
  unknownFee,
} from './ui-project-video-foundation-fixtures.spec.mts'
import { openVideo, setupHarness, setScope } from './ui-project-video-foundation-harness.spec.mts'

const quote = { ...quotePayload().quote, source: 'unknown', estimate: null, available: null }
test.beforeAll(() => prepareHarness())

async function start(page: Page, workbench: 'ic' | 'cy', price: unknown) {
  const traffic = await setupHarness(page, {
    quote: () => ({ status: 'ok', quote: price }),
    submit: () => resultPayload({ fee: unknownFee }),
  })
  if (workbench === 'cy') await setScope(page, { workbench, workspaceId: 'ws-cy' })
  await openVideo(page, '合成模型 ' + (workbench === 'cy' ? 'ws-cy' : 'ws-a'))
  await page.getByTestId('video-param-prompt').fill('海面晨光')
  await page.getByTestId('video-submit').click()
  return traffic
}

for (const workbench of ['ic', 'cy'] as const) {
  test(workbench + ' 缺价且无账户或旧额度用尽，确认一次才提交原单', async ({ page }) => {
    const traffic = await start(page, workbench, { ...quote, available: workbench === 'ic' ? null : 0 })
    const dialog = page.getByTestId('video-cost-confirm')
    await expect(dialog).toContainText('费用待核')
    await expect(dialog).not.toContainText('¥0')
    expect(traffic.submits).toHaveLength(0)
    await dialog.screenshot({ path: test.info().outputPath('pending.png') })
    await dialog.getByRole('button', { name: '知悉风险，继续生成' }).click()
    await expect(page.getByTestId('video-task-item')).toContainText('实扣待核')
    expect(traffic.submits.map((s) => s.body)).toEqual([
      { ...traffic.quotes[0]!.body, confirmation: quote.confirmation },
    ])
    expect(traffic.submits[0]?.workbench).toBe(workbench)
    expect(traffic.blocked).toEqual([])
  })
}

test('零报价独立展示，价格冲突保留失败且不自动重投', async ({ page }) => {
  const traffic = await start(page, 'ic', { ...quotePayload().quote, estimate: 0, available: 0 })
  const dialog = page.getByTestId('video-cost-confirm')
  await expect(dialog).toContainText('渠道报价 ¥0.00')
  await expect(dialog).not.toContainText('费用待核')
  await dialog.screenshot({ path: test.info().outputPath('zero.png') })
  const requests: string[] = []
  await page.route('**/models/generate', (route) => {
    requests.push(route.request().postData() ?? '')
    return route.fulfill({ status: 409, json: { code: 'PRICE_CHANGED', message: '价格版本已变化' } })
  })
  await dialog.getByRole('button', { name: '确认生成' }).click()
  await expect(page.getByTestId('video-task-item')).toContainText('价格版本已变化')
  expect(requests).toHaveLength(1)
  expect(traffic.quotes).toHaveLength(1)
  expect(traffic.recovers).toEqual([])
  expect(videoFeeText({ ...unknownFee, gross: 0, net: 0 })).toContain('实扣 ¥0.00')
})

test('缺价时撤权收回确认，旧额度为负也不能替代授权', async ({ page }) => {
  const traffic = await start(page, 'ic', { ...quote, available: -1 })
  const dialog = page.getByTestId('video-cost-confirm')
  await expect(dialog).toBeVisible()
  await setScope(page, { canWrite: false })
  await expect(page.getByTestId('video-readonly-note')).toBeVisible()
  await expect(dialog).toHaveCount(0)
  expect(traffic.submits).toEqual([])
  expect(traffic.recovers).toEqual([])
})

test('缺少服务端确认时，零余额不会触发确认或派单', async ({ page }) => {
  const traffic = await start(page, 'ic', { ...quote, available: 0, confirmation: null })
  await expect(page.getByText('视频费用响应不完整，请重新核价')).toBeVisible()
  await expect(page.getByTestId('video-cost-confirm')).toHaveCount(0)
  expect(traffic.submits).toEqual([])
})

test('余额不能替代服务端确认、有效价格版本和合法金额', () => {
  for (const patch of [
    { confirmation: undefined },
    { confirmation: '' },
    { priceVersion: '' },
    { estimate: 0 },
    { source: 'admin' },
    { available: '0' },
    { available: undefined },
  ]) {
    expect(() => parseVideoQuote({ ...quote, available: 0, ...patch })).toThrow()
  }
})

test('CY 图书保留确认摘要，缺价和真实零价分列', () => {
  const billing = {
    status: 'usage_only' as const,
    taskKind: 'book_free',
    operation: 'book.free',
    model: 'demo',
    pricingRuleId: null,
    pricingRuleVersion: null,
    terms: [],
    description: '仅记录用量',
    digest: 'd1',
  }
  expect(billingSummary(billing)).toContain('费用待核')
  expect(
    billingSummary({
      ...billing,
      status: 'priced',
      terms: [
        { unit: 'provider_fee_micros', estimateAmount: 0, multiplierNumerator: 1, multiplierDenominator: 1 },
      ],
    }),
  ).toContain('0.000000 元')
  expect(confirmationBodyOf(null)).toBeNull()
  expect(confirmationBodyOf({ id: 'c', digest: 'd1', confirmedAt: null })).toEqual({
    confirmationId: 'c',
    billingDigest: 'd1',
    confirmed: true,
  })
})

const components = `
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {RunPanel,RunSteps} from '../app/workbench/[workbench]/projects/[projectId]/workflows/RunPanel.tsx'
import {StudioCreationRuns} from '../app/workbench/[workbench]/projects/[projectId]/books/StudioCreationRuns.tsx'
import {ImageCreationTaskUsage} from '../app/ic-007/image/ImageCreationTaskUsage.tsx'
import {ImageCreationActionPanel} from '../app/ic-007/image/ImageCreationActionPanel.tsx'
import '../node_modules/@optisensus/ui/src/tokens.css'
import '../node_modules/@optisensus/ui/src/styles.css'
import '../app/globals.css'
const step={stepId:'review',type:'confirm',title:'人工审批',status:'waiting_confirmation',dependsOn:[],attempts:[],requires:[],decision:null}
const run={runId:'run-1',workbench:'ic',name:'合成工作流',workflowVersion:1,createdAt:'2026-12-01T00:00:00Z',steps:[step],status:step.status,progress:{total:1,succeeded:0,waitingConfirmation:1}}
const failure={...run,status:'failed',steps:[{...step,status:'failed',error:{code:'BUDGET_ACCOUNT_MISSING'}}]}
const book={id:'book',mode:'free',batchIndex:null,status:'awaiting-confirmation',confirmation:{id:'c',digest:'d1',confirmedAt:null},billing:{status:'usage_only',description:'仅记录用量',terms:[],digest:'d1'}}
function Fixture(){
 const [checks,setChecks]=useState({})
 const [events,record]=useState([])
 const emit=value=>record(old=>[...old,value])
 const controller={draft:{references:[],countInput:'1'},action:{state:'idle'},upload:{},capabilities:[],system:{value:''},canWrite:true,hydrated:true,projectId:'p',tasks:[],handleGenerate:()=>emit('image')}
 return <>
 <ImageCreationActionPanel controller={controller}/>
 <ImageCreationTaskUsage task={{usage:null}}/>
 <ImageCreationTaskUsage task={{usage:{providerFeeCny:null}}}/>
 <ImageCreationTaskUsage task={{usage:{providerFeeMicros:0}}}/>
 <StudioCreationRuns runs={[book]} catalog={{modes:[]}} batch={{checks,setCheck:(id,v)=>setChecks({[id]:v})}} feedback={{busy:null}} canWrite actions={{confirmRun:r=>emit(r.confirmation.id)}}/>
 <RunPanel run={{...run,workbench:'cy',meterOnly:true}} canWrite busy={null}/>
 <RunSteps steps={[step]} canWrite busy={null} onDecide={(_,decision)=>emit(decision)}/>
 {[undefined,false,true].map((mode,i)=><RunPanel key={i} run={{...failure,meterOnly:mode}} canWrite busy={null} onResume={()=>emit('resume')}/>)}
 <output>{events.join(',')}</output>
 </>
}
createRoot(document.body.appendChild(document.createElement('main'))).render(<Fixture/>)
`

async function renderComponents(page: Page) {
  const entry = fileURLToPath(new URL('./channel.tsx', import.meta.url))
  const result = await build({
    configFile: false,
    oxc: { jsx: { runtime: 'automatic' } },
    envFile: false,
    logLevel: 'error',
    plugins: [
      {
        name: 'channel',
        resolveId: (id) => (id === entry ? id : null),
        load: (id) => (id === entry ? components : null),
      },
    ],
    build: { write: false, rolldownOptions: { input: entry } },
  })
  if (Array.isArray(result) || !('output' in result)) throw Error('组件构建失败')
  await page.route('**/*', (route) => route.abort())
  for (const item of result.output) {
    if (item.type === 'asset' && item.fileName.endsWith('.css'))
      await page.addStyleTag({ content: String(item.source) })
    if (item.type === 'chunk' && item.isEntry) await page.addScriptTag({ content: item.code, type: 'module' })
  }
}

test('IC 图像与 CY 图书区分待核和真零，保留用户确认', async ({ page }) => {
  await renderComponents(page)
  await expect(page.getByTestId('image-creation-status')).toContainText('费用待核')
  await expect(page.getByTestId('image-task-usage').first()).toContainText('费用待核')
  await expect(page.getByTestId('image-task-fee')).toHaveText([/费用待核/, /0\.000000 元/])
  await page.getByTestId('image-generate-button').click()
  await expect(page.getByTestId('creation-pending-billing')).toContainText('费用待核')
  const submit = page.getByTestId('creation-pending-confirm')
  await expect(submit).toBeDisabled()
  await page.getByTestId('creation-pending-confirm-checkbox').check()
  await submit.click()
  await expect(page.locator('output')).toHaveText('image,c')
})

test('工作流仅在显式计量模式提示待核，旧响应和关闭模式保留预算指引', async ({ page }) => {
  await renderComponents(page)
  const failures = page.getByTestId('workflow-failure-banner')
  await expect(failures).toHaveText([/配置预算账户/, /配置预算账户/, /费用待核/])
  await expect(failures.last()).not.toContainText('配置预算账户')
  await expect(page.getByTestId('workflow-gate-banner')).toContainText('费用待核')
  await expect(page.locator('output')).toBeEmpty()
  await page.getByTestId('workflow-gate-banner').screenshot({ path: test.info().outputPath('gate.png') })
  await page.getByTestId('workflow-approve-review').click()
  await page.getByTestId('workflow-resume-run').last().click()
  await expect(page.locator('output')).toHaveText('approve,resume')
})
