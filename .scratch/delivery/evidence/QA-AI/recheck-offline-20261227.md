# QA-AI 独立离线复验 · 2026-12-27 UTC

维持 **in-progress**，六项均未签收。业务 feature/sunwentong `b6b26f3a`、中台 `b1dc0579` 均有并行未提交变更。Node 26.14.0、pnpm 11.21.0、TypeScript 7.0.2。沿用 [原版版本表](../../../../docs/baseline/original-behavior.md) 中 IC 公开版 7db82413、便携版 0.8.5（私有提交未知）、CY 1.3.0、JM 20261219。按 pstack 行为、边界、实际产物三项原则与 verify-optisensus 复核，仅限合成输入及本机回环。未运行快照，未联网实调。

> 后续 JM-004 已前置拒绝超限提示。下方 402 码点受理断言和回环输出保留为首败证据，当前版本请用[修复后复跑命令](../QA-AI.md#jm-004-百炼提示合计上限复验)。

## 无需凭据即可处理

1. **JM-004 可复现的受理错误**。百炼同时声明字符串 hints 和 prompt，不声明 keywords。Web 表单输入 186 个 𠀀，medium，原版 transcription.py:19–25 允许。Web buildTranscribePayload 通过，业务 HTTP 202，模拟语音订单 1。两条文本分别 194、208 码点，中台 collectHints 抛 rejected，新增供应商 POST 0。185 字对照合计 400，在适配器成功。根因在 apps/web/lib/jm-transcription-form.ts 的 mappedKeywordError 和 apps/api/src/jm/transcription-parameters.ts 的 validateSpeechHints 逐条检查，../tc-agent-runtime/platform/api/src/models/bailian-speech.ts 还按同轮合计检查。建议由产品写入方按百炼档案和最终默认值统一检查，前端显示总数，API 超限返回 400 且零送单，补 400/401/402 及通用档案回归。不得静默裁剪。脚本断言当前故障便于复现，修复后应改验拒绝发生在受理前。
2. **IC-010 原版差异需决定**。从原版 canvas/agent/skills/core.ts 的手册正文起点到末尾取值，段落按源码边界取，不对比较文本 trim 或归一化。与实际首轮 system 对照，首差 UTF-8 字节 2134（零起），原文进入第 3 节，新版跳到第 7 节。原段 16871 字节，新版整条 8143 字节。原段仅为 canvas-agent-skills.ts:18,80 拼接的第一部分。canvas-agent-tools.ts:71,77–88,154 的 update_text_node 描述“更新现有文本节点的标题或正文。”与 canvas-assistant/catalog.ts 的“更新授权范围内文本节点的标题或正文”首差字节 6。原版三字段为普通 string，新版 nodeId 1–128、title 1–200、content 最多 8000。建议负责人确认授权提案语义、技能裁剪与工具约束，保留安全限制和原基线。历史“差异 0”仅适用于新版授权请求送达适配器的比较。
3. **分支仍可离线补测**。按 CY planner.py:316–348 补带推理档位的业务档案，按 IC canvas-agent.ts:149,298,419,542 核对 structured-json、Responses、Gemini 实际可达性，无法到达的分支登记替代决定。复核研究选题从采集到页面触发、OCR 空结果和实时终稿重放。不要用适配器单测替代业务入口。

## 本轮核对

- [提示词审计](prompt-parity-audit-20261227.md) 的 22 组 UTF-8 相等，另从快照构造的 IC-017 三份与 CY-011 一份样例指纹均与既有独立断言吻合。CY 直接解析 Node 默认报告器输出的单行 JSON，无反斜杠替换，按 book_studio.py:469–472 比较完整双消息，3606 字节，SHA-256 `e80df326e01ba1e75569288538f925a18e4ac40e93c70c0ea813f6adc007aafc`。JM transcription.py:42 缺省词与业务常量 39 字节逐字相等。旧检索 29+15 文件、六组通配 30+20+18+9+4+2 共 83 个唯一文件仍成立。529/529 属历史轮次。
- 复算历史 real-spotcheck 与 happywan-smoke 两个 JSON 的 SHA-256 均与主审计末表一致。对 ff502db5 和 15b296d7 分别做本地 git diff，百炼语音、HappyWan、Seedance 实现已变。仍缺同版授权档案、真实模型路由、语音与视频资产授权、受理取回、保存及实际计量。负责人需确定是否接受 Whisper medium/small 改云模型、zh 提示、beam 5、温度 0、VAD 500/400 ms、20 秒窗、逐词时间和复核指标差异，以及独立热词权重和标点策略。不得从模拟权重 3 推断生产配置。

## 当前回环与历史口径

[首轮业务脚本](business-loopback-20261227.md)保留首败。其后半段假设截断时存在 output.text，且提示与音频在同一条 message，当前已失效。下方复跑保留原业务采集和工具预期，按现行协议分别断言失败状态和独立 user 消息，未用实收重录预期。首次临时脚本名与 Python re 重名，改名后又误用 env.close，改用测试环境的 stop 后通过。原始字节差异、状态及 13 次 POST 摘要见下方输出。

- 业务取 6 份样例。IC-010 首轮纯工具回执经策略与业务解析成功，续轮三种中止均 failed，tool_choice、工具名、ID、顺序与授权版描述完整保留。CY-011 普通选题截断、空白均 failed。IC-006 两份均为 0.2。以上 8 次与历史修复后表的对应指纹一致，不含研究轮次。JM-004 一次按 hints、原 prompt、音频顺序和 zh、wav、字符串 16000 核对完整 JSON，替代 URL 不证明实际转码。
- 另 4 次是独立探针。两种 response_format（json_object、名为 canvas_agent_actions 的 json_schema）映射正确，temperature=0 保留，max_tokens=97、top_p=0.7、reasoning_effort=high 缺失。根因是 bailian-provider.ts:138–151 的 llmBody 只读取 temperature。前两项非 IC-006 原版要求，CY 原版仅配置推理档位时追加 reasoning_effort。需决定支持或显式拒绝的字段，尚未证明业务可提交这些选项。另两次分别为 400 码点和权重 3 的 vocabulary。402 与 transcribeModel=small 均在适配器拒绝，无额外 POST。档案声明 small 的旧成功测试用 mock，不能证明百炼支持。
- 模型 qa-text 为合成代号，文件转写走 qwen-audio-3.0-asr-flash 适配器。未复跑历史 21 秒 WAV、同版真实接口、全仓 verify 或迁移门禁。两仓独立进程只传合成 JSON。

## 定向命令

从[主证据](../QA-AI.md)中 IC/CY 百炼出口修复和 JM-004 百炼文件转写复验两节，按原 node --test 命令分别运行 IC 29/29、CY 17/17、JM 61/61（历史 60）、旧 HTTP 5/5，旧进度三项未复现。中台两条 vitest 原命令分别 77/77（历史 56）和 91/91（历史 88），重叠文件不相加。doctor 和三包 typecheck 通过。Playwright 用现有本地构建，唯一输出目录，1/1，只验证模式限制与热词清空，未覆盖双提示总长。

```sh
export npm_config_offline=true NEXT_TELEMETRY_DISABLED=1
D=$(mktemp -d /tmp/qaai.XXXXXXXX)
pnpm run doctor
pnpm --filter @optisensus/api exec tsc -p tsconfig.json --outDir "$D/dist"
pnpm --filter @optisensus/api typecheck
pnpm --filter @optisensus/web typecheck
(cd ../tc-agent-runtime && pnpm --filter @tongchong/platform-api typecheck)
files=(apps/api/test/qa-ai-*.test.mts apps/web/test/qa-ai-transcription.spec.mts apps/web/test/jm-transcription-model.test.mts apps/api/src/jm/transcription-{parameters,policy}.ts apps/web/lib/jm-transcription-form.ts)
pnpm exec oxlint --type-aware "${files[@]}"
pnpm exec oxfmt --check "${files[@]}"
(cd apps/web && pnpm exec playwright test test/qa-ai-transcription.spec.mts --output="$D/pw" --global-timeout=230000 --reporter=line)
node --test --test-concurrency=1 --test-timeout=120000 apps/api/test/{ic-017-prompts,jm-007-original-request}.test.mts
```

补充两文件 9/9，业务五组合计 121/121。7 文件 lint 与格式检查退出 0。中途 jm/generation-budget-intent.js 有并行更新，第二次临时编译后与 apps/api/dist 同名文件无差异，后者另有三个额外文件，未清理。单独复跑 jm-007-original-request 4/4，不重复计数。

## 回环复跑

从业务仓根目录运行，需要现有 API 构建和相邻中台工作树。输出前两行依次为工具描述、手册与 system 的首差字节、各自长度和 SHA-256。请求指纹仅作观测。

```sh
python3 - <<'PY'
from pathlib import Path
import os,subprocess
doc=Path('.scratch/delivery/evidence/QA-AI/business-loopback-20261227.md').read_text()
business,provider,_=[block.split('\n```')[0] for block in doc.split('```js\n')[1:]]
def run(js,cwd='.',**env):
    cmd=['node']+(['--import','tsx'] if cwd!='.' else [])+['--input-type=module']
    return subprocess.check_output(cmd,cwd=cwd,input=js,text=True,timeout=120,env=dict(os.environ,**env))
samples=run(business).splitlines()[-1]
import json,re,hashlib
a=Path('references/InfiniteCanvas/upstream/web/src/app/(user)/canvas/agent')
sample=json.loads(samples)[0]['input']
def delta(x,y):
    u,v=x.encode(),y.encode()
    i=next((i for i,(m,n) in enumerate(zip(u,v)) if m!=n),min(len(u),len(v)))
    print(i,len(u),len(v),hashlib.sha256(u).hexdigest(),hashlib.sha256(v).hexdigest())
delta(re.search(r'defineTool\("update_text_node", "([^"]+)"',(a/'canvas-agent-tools.ts').read_text())[1],sample['tools'][0]['description'])
delta((a/'skills/core.ts').read_text().split(chr(96)+'\n',1)[1].rsplit('\n'+chr(96)+'.trim()',1)[0],sample['messages'][0]['content'])
boundary=business[:business.index('const { harness')] + business[business.index('const env ='):business.index('  const result = await transcribe')]
boundary+="""
  const { buildTranscribePayload } = await import('./apps/web/lib/jm-transcription-form.ts')
  const profile = {available:true,profileKey:'qa-dual',parameters:{
    hints:{type:'string',required:false},prompt:{type:'string',required:false}}}
  const payload = buildTranscribePayload({profile,keywords:'𠀀'.repeat(186),values:{},transcribeModel:'medium'})
  assert.equal(payload.ok,true)
  const r=await transcribe(base.ctx,base.group,base.project.id,base.task.id,payload.value)
  const orders=sim.requests.filter(x=>x.method==='POST' && x.path==='/v1/speech/transcriptions')
  console.log(r.status,orders.length)
  assert.equal(r.status,202)
  assert.equal(orders.length,1)
  console.log(JSON.stringify(orders[0].body.model))
} finally {await env.stop()}
"""
rows=run(boundary).splitlines()
print(rows[-2])
probe=provider[:provider.index('  const transcript =')]
probe=probe.replace("console.log(reason,", "assert.equal(result.status,'failed');console.log(reason,")
probe+="""
  const replyOk={output:{text:'末字。',sentence:[]}}
  await send(speech,replyOk)
  const hints='可能出现的词语：合成词，末字'
  const prompt='大家好，今天和大家聊一聊。'+hints+'。'
  assert.deepEqual(seen.at(-1),{model:'qwen-audio-3.0-asr-flash',input:{messages:[
    ...[hints,prompt].map(text=>({role:'user',content:[{type:'input_text',text}]})),
    {role:'user',content:[{type:'input_audio',input_audio:{data:audioUrl}}]}
  ]},parameters:{format:'wav',sample_rate:'16000',language_hints:['zh']}})
  const over=JSON.parse(process.env.OVER)
  const lengths=[over.parameters.hints,over.parameters.prompt].map(s=>Array.from(s).length)
  assert.deepEqual(lengths,[194,208])
  await assert.rejects(send({...speech,parameters:over.parameters},replyOk),{kind:'rejected'})
  assert.equal(seen.length,5)
"""
probe+=provider[provider.index('  const [sys, user]'):].replace('receipts.ideas.push(parsed.output.text)',"assert.equal(parsed.status,'failed')").split("  console.log('receipts'")[0]
probe+="""
  assert.deepEqual(diffs,[])
  const schema={type:'object',properties:{title:{type:'string'}}}
  for(const responseFormat of [{type:'json_schema',name:'canvas_agent_actions',schema},{type:'json_object'}]){
    const sample={...cy,input:{...cy.input,responseFormat},parameters:{temperature:0,max_tokens:97,top_p:0.7,reasoning_effort:'high'}}
    await send(sample,{choices:[{message:{content:'{}'}}]})
    const body=seen.at(-1)
    assert.deepEqual(body.response_format,responseFormat.type==='json_object'?responseFormat:
      {type:'json_schema',json_schema:{name:'canvas_agent_actions',schema}})
    assert.equal(body.temperature,0)
    console.log('未转发',Object.keys(sample.parameters).filter(key=>!(key in body)))
  }
  const term='𠀀'.repeat(185)
  const values={language:'zh',hints:'可能出现的词语：'+term,prompt:'大家好，今天和大家聊一聊。可能出现的词语：'+term+'。'}
  await send({...speech,parameters:values},replyOk)
  assert.deepEqual(seen.at(-1).input.messages.slice(0,2).map(x=>x.content[0].text),[values.hints,values.prompt])
  await send({...speech,parameters:{language:'zh',prompt,keywords:'合成词，末字',hotwordWeight:3}},replyOk)
  assert.deepEqual(seen.at(-1).parameters,{format:'wav',sample_rate:'16000',language_hints:['zh'],vocabulary:{合成词:3,末字:3}})
  await assert.rejects(send({...speech,parameters:{transcribeModel:'small'}},replyOk),{kind:'rejected'})
  assert.equal(seen.length,13)
  console.log(seen.map(x=>hash(JSON.stringify(x))))
  console.log(JSON.stringify(receipts.tool))
}finally{server.closeAllConnections();server.close()}
"""
result=run(probe,'../tc-agent-runtime',QA_SAMPLES=samples,OVER=rows[-1]).splitlines()
print(*result[:-1],sep='\n')
print(run("""import {parseAssistantStep} from './apps/api/dist/canvas-assistant-output.js'
import assert from 'node:assert/strict'
const tool=JSON.parse(process.env.TOOL)
assert.deepEqual(parseAssistantStep(tool,1,true,[])?.toolCalls,tool.toolCalls)
console.log('tool ok')""",TOOL=result[-1]))
PY
```

```text
6 45 51 108eef41ed59ac722d85668d4419b82a466b54233757d04b468a496341d6acc4 624b24ff865feb93b207120b4ec3c911b861da65480cb1a019531d3ac80b374b
2134 16871 8143 d813ed9d9255cff2096c720aba995df243a30271d6623081480c0795112f8368 0d457a95c274ae54d9702c0680150da104b408b7b12980b6f091e89438c9b95a
202 1
length failed auto update_text_node
content_filter failed auto update_text_node
max_tokens failed auto update_text_node
IC differences []
CY length failed undefined
CY stop failed undefined
diff []
未转发 [ 'max_tokens', 'top_p', 'reasoning_effort' ]
未转发 [ 'max_tokens', 'top_p', 'reasoning_effort' ]
[
  'b94bd956bdf493409ff5c6bceaa896440640c78e1c7fbeaa114ceba21f4b6269',
  'bebd3993774f97872f724d4c30c3c996e974175cc28a41766db7f158e7ad7be8',
  'bebd3993774f97872f724d4c30c3c996e974175cc28a41766db7f158e7ad7be8',
  'bebd3993774f97872f724d4c30c3c996e974175cc28a41766db7f158e7ad7be8',
  'a076e0399a71232ccda2bd2fb18038d331568009d3e0f8cb55b3414a23393773',
  'c7d084e80410a7c092b8b1ecfce1dd0812bd44336521f9fc8d68b0db03a92cd2',
  'c7d084e80410a7c092b8b1ecfce1dd0812bd44336521f9fc8d68b0db03a92cd2',
  '0a9f6158ab820af5e458495d5c3fd2b4a884f539d65509b631e233b028033ef2',
  '8da8378260bd20de4c9c1bbb275dd17275b0ede1ae47a167c0bcc862a5a364db',
  '641296716b144d11e3114d83a16bbe1755e33d48ef3092af09ce5b405731d4b2',
  '30d76a5905bb00e0df532cba31b778aadf157ccaa342590e5a39d70b85f035ea',
  'f4182a90476432f2516b54f05b5ff88553ba7d27145f4e962871e781bac56715',
  'dcf7c54b934700c6a29f2365fd50075ddea915c4b16cfe0fa1773d4cb4a6ca96'
]
tool ok
```
