# 双仓未提交改动合并复核

2026-12-26 本机时间。Optisensus 基线 b6b26f3a，中台 tc-agent-runtime 基线 b1dc0579，包含指定范围的未跟踪文件。建议暂缓 IC-013 合并。下列三项均以合成数据复现。路径默认相对业务仓，中台路径以 platform/ 开头。

## P1 · IC-013 默认转写可能一直停在归一化

- 入口见 apps/api/src/hypit-remake/controller.ts:37、gateway.ts:212、gateway.ts:222。提交返回 normalizing 后，继续查询仅走 lookupTranscription。apps/api/src/platform-gateway.service.ts:331、:380 在有原单号时使用普通 GET，apps/api/src/speech-gateway.client.ts:260 默认仅有 speech.read。无单号时中台 platform/api/src/speech/service.ts:149 直接返回记录。
- 复现时选择带音轨的合成视频，开启中文转写，令首次请求在归一化任务排队时返回 202。待归一化成功后，用同一 run 连续查询三次。中台在 platform/api/src/speech/service.ts:281 检查执行权限并提前返回，后续转写和导演步骤无法启动。原预留可能一直等待终态。
- 进程内探针调用已有 dist 的 transcribe 和 PlatformGatewayService.boundedSpeechApi，接中台源码 SpeechService.get。模拟已绑定预留、存储和完成的归一化执行。三次均为 read、Waiting 语音转写，completeWrite 次数为 0。对照以 speech.read speech.execute 读取同一单，进入 completeWrite 一次即停止。验证到归一化归档入口。
- 回归应覆盖首单 normalizing → 归一化成功 → 同单推进。已有按权限和原预留校验的入口见 apps/api/src/platform-gateway.service.ts:295、:391 和 apps/api/src/speech-progress.ts:20。

## P2 · IC-013 采样未确认后重试会新建执行

- apps/api/src/hypit-remake/inspect.ts:95、:105、:159、:232。采样以临时 writeId 派生幂等键。提交响应丢失且查单未知时抛 MEDIA_INVALID，缓存删除原请求。controller.ts:88 返回 422，apps/web/lib/hypit.ts:290 与 apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/use-analysis.ts:65 还会清空 run。
- 用 apps/api/test/hypit-sample-fixture.mts 的 inspection 构造同一项目、同一 run、同一片源和共享 samples。每次发放不同 writeId，提交返回 ambiguous，查单返回 unknown 且 mayAutoResubmit=false。连续调用两次 inspectVideo，实际轨迹为提交与查单 hypit-cd4aec93a5e55，缓存大小 0，再提交与查单 hypit-df7fe4c8af7b8，缓存大小 0（仅列键前缀）。
- 首单若已受理，用户再次操作可产生两次媒体执行，原写授权与结果失去恢复入口。中台同键锁无法合并两个不同的键。未实测重复扣款。回归需在第二次操作时让原单可查，断言复用首单及对应写授权。

## P2 · IC-013 到 Popost 的未保存交接会跨账号读取

- apps/web/app/workbench/[workbench]/projects/[projectId]/hypit/use-studio.ts:37 将改编要求、素材名和版本号存入 localStorage。apps/web/lib/hypit-popost-handoff.ts:26 只按空间和项目分键。apps/web/app/workbench/[workbench]/projects/[projectId]/popost/use-popost-workspace.ts:31 在加载工程后直接消费，普通入口也会触发。
- A 发起交接后在 Popost 加载完成前关页，或让工程列表请求失败。B 在同一浏览器登录并打开同一项目的 Popost。前提是两人都有该项目访问权。B 会看到 A 未保存的内容并消耗交接记录。
- 用共享 Map 模拟 localStorage，调用 saveHypitPopostHandoff、consumeHypitPopostHandoff、draftFromHypitHandoff。切换用户 A 到 B 后读到 A-only、A.mp4、v-A，B 草稿 script 为 A-only，剩余键数 0。验证范围为文本与元数据，未验证媒体读取。回归应验证其他会话打开普通入口时无法读取或清除 A 的记录。

## 验证范围

pstack 使用 blast-radius 追踪跨仓调用，使用 principle-make-operations-idempotent 检查重试。两仓 git diff --check HEAD 通过。MP-003 v3.1 目录对比仅中台多 README.md。定向测试共 273 项通过，均使用本机环境。业务 HTTP 测试沿用现有构建产物。未做真实 COS、付费供应商或生产联调。

- apps/api 下 node --test --test-timeout=45000 --test-concurrency=1 test/{mp003-v31-*,hypit-*,eng-cos-http,qa-ai-file-asr*,qa-booktext-references,jm-happywan-profile}.test.mts 通过 71 项，覆盖三台 COS 回环、采样、模型回执与预算恢复。
- apps/web 下 node --test --test-timeout=30000 test/{ic-013-hypit*,jm-transcription-model}.test.mts 通过 28 项。通配符包含会自动写截图的浏览器用例，source-policy.png 产生差异，已从开工时干净的索引恢复并核对。复跑只读测试应显式列出 ic-013-hypit.test.mts 和 ic-013-hypit-studio.test.mts，跳过浏览器用例。
- 中台 platform/api 下 Vitest --no-cache 运行 cos-http、cos-store、execution、bailian-provider、invocation-state 共 77 项，execution-media.e2e 和 bailian-protocol 共 57 项。platform/workers/media 的 engine 测试通过 40 项。platform/database/src/execution-repository.ts:1000、:1128 复用同一事务锁，platform/api/src/execution.test.ts:499 验证持锁期间查单等待，释放后返回 204。
