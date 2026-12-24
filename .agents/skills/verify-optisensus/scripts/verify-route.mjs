// 仅选择本地指导，不运行待审项目或任何外部操作。
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
const request = process.argv.slice(2).join(' ')
const selected = new Set()
const add = (name) => selected.add(name)
const formal =
  /并发|乱序|租约|死锁|状态机|幂等|重试|重提|扣费|计费|计量|预留额度|重复提交|事务消息|outbox|race condition|concurren|idempoten|double.charge|retry|state machine|不变量|形式化|模型检查|证明|TLA\+|TLC\b|Lean\s*4|Z3\b/i.test(
    request,
  )
const drift = /重构|合并|漂移|同步验证|维护验证|更新模型|refactor|merge|drift/i.test(request)
if (formal) {
  if (/状态机|state machine/i.test(request)) add('principle-model-the-domain')
  if (/幂等|重试|重提|扣费|重复提交|idempoten|retry/i.test(request))
    add('principle-make-operations-idempotent')
  if (/并发|乱序|租约|死锁|race condition|concurren/i.test(request))
    add('principle-separate-before-serializing-shared-state')
  add(drift ? 'maintain-formal-verification-skill' : 'create-formal-verification-skill')
  if (!/仅用\s*Z3/i.test(request)) add('statechart')
}
if (/属性测试|随机输入|边界值|fast-check|hypothesis|property.based/i.test(request))
  add('principle-test-behavior-not-implementation')
if (/用户验收|页面验收|功能基线|端到端|验收覆盖|功能地图|浏览器验收|E2E\b|Playwright/i.test(request))
  add(drift ? 'maintain-verification-skill' : 'create-verification-skill')
if (/架构|模块边界|architecture/i.test(request)) add('architect')
if (/影响范围|调用方|blast.radius/i.test(request)) add('blast-radius')
if (/性能|耗时|benchmark/i.test(request)) add('benchmark-checklist')
if (/长任务|决策记录|无人值守|审计轨迹/i.test(request)) add('show-me-your-work')
if (/类型建模|类型约束/i.test(request)) add('principle-type-system-discipline')
for (const name of selected) {
  const path = join(
    process.env.PSTACK_SKILLS_DIR ?? join(homedir(), '.local/share/pstack/skills'),
    name,
    'SKILL.md',
  )
  if (!existsSync(path)) throw new Error('缺少 ' + path)
  console.log(path)
}
