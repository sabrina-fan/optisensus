# IC-SKILL-SELECT · 助手选择并使用创作技能

版本　Optisensus 基线 `e7cec629f9ebdb7b1c5c8152bc36f15e1ffbfd29`，实现 `f2d8c314290a0f7856e53c05927d25e32ab860b0`。t1g8 在 `work/parity-skill` 本地提交，t1fx 负责集成。

复跑　API 18/18，提取测试夹具后本票 3/3 再次通过。Playwright 旧单选与本票 2/2，正式画布 MCP 与本票 7/7，两组包含同一本票用例。命令见下文。

结果　同一合成账号和画布在独立 HTML、正式 React 中发送相同的提示、节点和四项技能。混选五项、移除、拒绝超限、撤权、重试和重开均通过本票离线验收。

## 原版依据与首败

- [产品决定 E](../asset-library-decision.md) 要求技能只随本轮发送。只读核对 `references/InfiniteCanvas/upstream/web/src/app/(user)/canvas/` 下的 `types.ts`（上限 5）和 `components/canvas-assistant-panel.tsx` 第 285–294、438–459 行（去重、超限提示、发送前检查可用性）。未运行原版。
- 本仓原先仅支持系统技能单选。混合五项请求首次返回 HTTP 400 `INVALID_ASSISTANT_INPUT`。独立 HTML 通过后，正式画布仍只有系统单选框，等待“个人 · 分镜”复选框超时。对应本地日志为 `.cache/skill-red.log`、`.cache/skill-browser3.log`。

## 双端操作与副作用

1. 在 Playwright 同源测试页 `/skills/` 打开 [独立 HTML](../../../apps/web/test/support/ic-skill-select.html)，建立个人技能“分镜”，刷新回读。输入“请概括合成笔记”，引用 `text-1`。
2. 勾选“分镜”和公共技能 story0 至 story3。第六项 story4 被拒绝并提示“最多选择 5 项技能”。移除 story1 后发出四项。模拟首次请求断网，输入和选择保留，重试沿用原请求键。
3. 同一账号进入 `/ic-001/canvas?workspaceId={空间}&canvasId={画布}`，打开画布助手，选择只读摘要授权，在“参数”中勾选引用节点和同一组技能。两端请求的技能顺序、提示和节点一致，模拟模型收到个人指令和 story0、story2、story3，未收到 story1、story4。
4. 成功后清空选择。正式页另建“光线”，刷新后可选，计数为 0/5。两端合计四次发送尝试，含两次主动拦截，创建和重开未另发助手请求。
5. 服务端验证旧单选兼容，下一轮不带上一轮的个人指令。重复项、第六项及写入模式返回 400。其他账号的个人技能、编辑前版本、已删除技能和已撤销授权返回 403，拒绝路径未增加模型调用。个人技能用例中模型可调用的工具仅有 `get_canvas_summary`。系统附件按技能和路径联合校验，跨技能串读被拒绝。

![独立 HTML](IC-SKILL-SELECT/html.png)

![正式画布助手](IC-SKILL-SELECT/react.png)

## 客户端和写入范围

独立页通过 `host.js` 绑定测试项目，复用 `shared.js` 与 `ic.js`，React 直接导入同源模块。下表中 `{根}` 为 `/api/workbench/workspaces/{空间}/workbenches/ic`。

| 业务客户端 | 方法与路径 | 行为 |
|---|---|---|
| shared.models.fetchSkillOptions | GET `{根}/models/system-prompts` | 读取可用系统选项 |
| shared.personalAssets.listPersonalAssets | GET `{根}/personal-assets` | 回读本人“创作技能”分类文本 |
| shared.personalAssets.createPersonalText | POST `{根}/personal-assets/entries` | 保存个人技能，正文最多 2000 字符 |
| ic.assistant.runAssistant | POST `/api/ic/canvas/{空间}/canvases/{画布}/assistant/run` | `systemSkill` 兼容字符串及 1 至 5 项数组，服务端按用户、空间、工作台、记录 ID 和更新时间复核个人技能 |

复用 IC-010、SH-004 与个人素材存储，未新增操作、表、数据库授权或跨仓契约。公共类型和 API 测试登记使用 t1fx 提供的补丁。实现提交共 14 个文件。

- `apps/api/` 下的 `package.json`、`src/canvas-assistant-http.service.ts`、`src/canvas-assistant/{run-input,system-refs,turn-session,turn-steps}.ts`、`test/ic-skill-select.test.mts`。
- `apps/web/` 下的 `app/ic-010/assistant-lab/{EmbeddedChatConversation.tsx,SkillPicker.tsx,SkillPicker.module.css,use-run-panel.ts}`、`lib/ic/assistant/assistant-api.ts`、`test/ic-skill-select.spec.mts`、`test/support/ic-skill-select.html`。

## 复跑与边界

从仓库根目录执行。使用隔离 PostgreSQL、合成文本和本机模型模拟器，浏览器拦截外联。

```sh
export DOCKER_CONTEXT=colima-optisensus NEXT_TELEMETRY_DISABLED=1
pnpm run doctor
pnpm --filter @optisensus/api... build
(cd apps/api && node ../../tools/dev/node-test.mts --test-timeout=180000 --test-concurrency=1 test/ic-skill-select.test.mts test/ic-010-system-refs.test.mts test/canvas-assistant-policy.test.mts)
pnpm --filter @optisensus/web build
(cd apps/web && pnpm exec playwright test -c playwright.config.mts test/ic-skill-select.spec.mts test/ic-010-system-refs.spec.mts --reporter=line)
(cd apps/web && pnpm exec playwright test -c playwright.config.mts test/ic-skill-select.spec.mts test/ic-010-board-mcp.spec.mts --reporter=line)
pnpm typecheck
pnpm architecture
pnpm affected --plan
```

- `doctor`、构建、类型、架构和提交钩子通过。助手目录出向依赖由 8 增至 9，可维护性提醒 0，新增重复率 0%。本地日志为 `.cache/skill-{final,refactor,browser4,board,ts,arch-final,commit}.log`。截图为 1440 × 960 浏览器视口中的实测区域。
- 本票按 pstack 的实现、行为测试、边界校验和产物核验原则执行，使用 Matt implement、tdd 和 verify-optisensus，参考 finesse-ui 与 frame-smith 的动效建议。
- `affected --plan` 判定全量，组合批次的 `verify` 由 t1fx 统一执行。未做原版运行回放、真实渠道或付费联调。未推送、未部署，未核验远端 CI。
