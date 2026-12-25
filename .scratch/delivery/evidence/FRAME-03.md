# FRAME-03 · 【CY·Studio】版本探测、精确取帧与附图

版本　Optisensus 工作树 `/Users/tongchong/Desktop/worktrees/optisensus/frame-03`（分支 `work/frame-03`，基线提交 `3df2ed39`，全部改动保留在本地工作树，未提交、未推送、未部署、未创建 PR、未派发子线程）。Node.js 26.14.0、pnpm 11.21.0、TypeScript 7.0.2、Next.js 16.5.3、NestJS/Fastify、Playwright 1.66.1、本机 FFmpeg/ffprobe。仅使用 1920×1080、24fps、12 个纯色帧、不含像素条码的本地合成 H.264 样片、临时 PostgreSQL、本机模拟中台与模拟 COS/对象存储、本机 FFmpeg/ffprobe 和本机 Chromium；未连接真实模型、真实 COS、付费任务、生产数据库或远端中台；`references/` 全程只读，未复制、导入、安装、格式化、构建或运行。

复跑　`pnpm typecheck`；`pnpm --filter @optisensus/api build`；`pnpm --filter @optisensus/web build`；`cd apps/api && node --test --test-concurrency=1 --test-timeout=180000 test/frame-studio-policy.test.mts test/frame-studio-http.test.mts test/frame-jobs-submit-http.test.mts test/frame-jobs-recovery-http.test.mts`；`cd apps/web && node --test test/frame-jobs-model.test.mts test/frame-jobs-route.test.mts test/frame-studio-model.test.mts`；`pnpm --filter @optisensus/web exec playwright test -c playwright.config.mts test/frame-studio.spec.mts`；`pnpm check`；`pnpm architecture`；`git diff --check`；`python3 -B docs/check_tickets.py --write`；`python3 -B docs/check.py`。

结果　类型检查、API 构建与 Web 生产构建全部通过。定向 API 测试 18/18 通过（28.19 秒）：图像信息解析 1 项、附图取证 1 项、源就绪判断 1 项、验图证明与失败码 1 项、预览令牌 1 项、上传续传与真实探测定位 1 项、精确取帧 41.66/41.67ms 与验图登记/COS 上传/结算/Range 1 项、预览 Range/过期刷新/撤销/历史隔离 1 项、上传续签与重复完成 1 项、验图与执行异常 1 项、引用未确认与缺失对象不建单 1 项，以及既有取帧单创建、恢复、重放与项目隔离回归 7 项。Web Node 测试 22/22 通过：既有取帧模型/路由回归 14 项，Studio 请求时间与附件约束、CFR 帧表边界、浏览器实际显示帧证明、旋转与截图尺寸、附件标记与重排、任务体与上传续传、API/事件解析 8 项。Playwright 浏览器测试 4/4 通过（30.8 秒）：主流程、同名 v2 与 v1 迟到历史隔离、非整数 PTS/越界/映射空隙拒绝、缺失 `requestVideoFrameCallback` 时无法证明实际 PTS 的拒绝；浏览器外联拦截列表均为空。`pnpm check` 通过：JS/TS 1323 个、Python 10 个、TS 7.0.2，Oxlint `--type-aware`、Oxfmt、dependency-cruiser、Ruff/ty/Import Linter 与 3 项导入契约（含同级模块无循环）全部通过。`pnpm architecture` 通过：可维护性提醒 0；重复片段对 527、工作区级新增重复率 3.73%（超过 3% 建议值，仅为非阻断提示），未改动基线与阈值；出向依赖增长仅打印提示。`git diff --check` 退出 0。`docs/check_tickets.py --write` 与 `docs/check.py` 通过。Playwright 在本地生产构建 Web、API、临时 PostgreSQL、本机模拟中台/COS、真实本机 FFmpeg/ffprobe 与 Chromium 中实际生成 14 张截图于 `.scratch/delivery/evidence/frame-03/`。

## 验收覆盖

### CY-007/03　确认当前播放器版本可取帧

- **上传续传与版本绑定（实测 + 模拟中台）**：复用 BASE-005 素材上传、版本绑定与 SH-002 引用/持有能力。API 与浏览器测试用合成样片走真实分段上传、撤销/中断后续签续传同一 `uploadId` 与同一对象版本、重开页面后继续补传；限定 PUT 只写模拟中台签发对象，浏览器不接触授权链接。重复完成只登记一次，源对象版本、字节数、SHA-256、星座持有与引用持有均按登记值核对。同名异内容上传创建新版本 v2，既有 v1 引用不漂移；v1 任务迟到只进入原历史，当前 v2 源、预览与编辑附件不变。
- **就绪判断（实测 + 模拟中台 + 真实探测）**：`POST .../source-readiness` 与 `GET .../sources/:versionId/video` 复用 MP-003 探测契约与媒体网关。网页区分「上传中」「确认中」「可定位」及失败原因；对象缺失、摘要/大小不符、引用未确认、持有未确认、探测失败与映射不明均返回明确原因或进入失败态，不生成取帧任务、不预留额度。源视频 Range 读取与非法范围拒绝已覆盖。
- **网页结果与副作用（实测）**：Playwright 页面展示所看版本、对象摘要、视频轨与探测参数、服务端确认映射，并断言素材版本、请求/实际帧时间、输出图片、预留与结算、事件记录和未执行依据。所有浏览器请求被拦截到本机 Web 服务。

### CY-007/06　将正确一帧附到本轮并回看原单

- **真实无条码视频精确帧（实测本机 FFmpeg/ffprobe + Chromium）**：合成视频为 12 个纯色帧（帧 0 红、帧 1 绿、帧 2 蓝），时基 1/300000、24fps。服务端按真实 PTS 区间取帧：请求 0.04166 秒换算整数 PTS 12498 命中帧 0 红帧，0.04167 秒换算 PTS 12501 命中帧 1 绿帧；两者虽都保存为 `0.042` 秒，附件序号、帧号与标记仍区分帧 0/1，不合并、不吸附、不取整猜帧。浏览器以 `requestVideoFrameCallback` 实际 `mediaTime` 证明显示帧，仅允许微秒取整误差；缺失回调、失配或歧义时拒绝附图并提示，不创建任务。非整数 PTS 无法表示、超出帧区间与映射空隙均在网页提示并阻止提交，不生成取帧单或预留。
- **JPEG 规格与通用附图区分（单测 + 实测）**：1920×1080 等比缩至 1280×720（长边最多 1280，短边四舍五入且至少 1 像素），640×360 保持原尺寸，JPEG 质量 0.88；通用后端附图归一化上限保持 1920 并与播放器截图上限 1280 区分。输出 JPEG 1280×720、真实尺寸与摘要经服务端解析校验。
- **混合附件规则（单测 + HTTP + 浏览器实测）**：静态 PNG/JPEG/WebP 与当前定位截图共用每轮最多 3 张、每张 1～5,000,000 字节、最多 24,000,000 像素；支持添加与粘贴，混入两张静态图再取一张当前帧可见，第四张、空图、超限、不可解码与并发防护均拒绝。静态图插到当前帧前按剩余项从 1 重排，移除当前帧同步删除标记并释放名额。标签为两位小数秒与版本文件名；帧标记为 `[cy-frame seq=... seconds=0.042 version=...]`（唯一序号、三位小数、版本），重复序号、非法版本、超出 0～10800 秒均拒绝。仅核对定位数据，不触发模型或自动发送截图。
- **验图、COS 上传、用量与历史重新鉴权（HTTP + 浏览器实测，模拟中台/COS）**：服务端核对任务/尝试、授权未过期、源对象版本、实际 PTS 与映射帧、JPEG 格式、尺寸、字节数、SHA-256 及解码结果后才登记输出对象并持有；错误帧/源、未证明实际 PTS、证据缺失、超限、摘要/大小/尺寸不符、不可解码、超时、盘满、过期尝试与持有失败均拒绝登记、不发布预览、不结算并释放预留（拒绝原因与事件均断言）。有效尝试只写指定模拟临时对象，成功后 `image/output` 登记与 `frame.output_verified`/`frame.output_registered` 事件、费用 360 微元与计算 1200ms 结算、用量汇总对账一致。输出与预览按历史原单重新鉴权读取，读历史预览不重复执行取帧；预览链接 Range、2 秒 TTL 过期刷新与撤销后 410 已覆盖。v1 迟到结果只入原历史，不贴入 v2；审批/素材修改仍分离，本票不自动发送截图。

## 首败与修复

1. 收尾整理触发可维护性门禁：多个源文件、测试与测试支撑文件超过单文件 400 行、函数 60 行、复杂度 10 或参数 5 限制；按职责拆分 API 就绪/精确流/预览/续传/失败流程、Web 模型与路由/浏览器流程辅助、模拟中台探测/执行/鉴权与策略校验模块，保持全部原测试名称、断言与 HTTP/网页行为不变，最终 105 个改动/新增 TS/TSX/MTS 文件在 `tools/dev/maintainability.json` 下 0 条诊断，`pnpm architecture` 可维护性提醒 0。
2. `pnpm typecheck` 首败于拆分后支撑模块未导出 `readJson`/`sendJson`/`sendProblem`/`isRecord`/`bearer`/`decodeSegment`、探测参数未收窄为记录类型以及路由测试上传请求体泛型 `Uint8Array<ArrayBufferLike>` 不可赋给 `BodyInit`；补充导出、显式收窄并把测试分片参数类型改为 `Uint8Array<ArrayBuffer>` 后通过。
3. `pnpm check` 先报 52 个文件格式差异，按项目 `quality.mts fix` 修正；随后报 `依赖边界违规 no-cycles`：Web `frame-studio-attachments.ts` 与 `frame-studio-attachment-format.ts` 循环导入；将附件共享类型移入无反向导入的格式叶子模块，并在附件模块仅类型导入后循环消除，3 项导入契约 KEPT。
4. `pnpm architecture` 复跑报 `reopenDelayedV1History` 参数数 6 超过上限 5；改为入参对象后通过，未扩大基线或阈值。
5. Playwright 版本隔离用例首败：`reopenDelayedV1History` 误从主流程 `shared.versionV2` 读取未定义值，断言期望为空字符串；改为显式传入本次上传生成的 `versionV2` 后 4/4 通过，原断言目标未降低。

## 缺口与边界

- **实测**仅限本机生产构建 Web/API、临时 PostgreSQL、真实本机 Chromium 与真实本机 FFmpeg/ffprobe，视频为本地合成员工程样片；**模拟**为本机模拟中台（授权/探测/执行/持有/输出）与模拟 COS/对象存储及用量预算配置；**未涉及**真实中台网络、真实 COS 鉴权/隔离/限流、真实模型/付费任务、生产数据库、跨仓部署与真实多租户并发；**未知**真实高码率/变帧率长视频性能、真实对象存储故障恢复与生产容量。
- 按 CY-007/03 原票说明，模拟 PUT 无法证明真实 COS 隔离；真实逐单对账留给 CY-007/11（工单书写为 11 真实逐单核对）。
- 历史截图仅作定位查看，不改变当前编辑目标，不参与自动剪辑目标切换或审批自动发送；本票不调用模型。
- 按用户要求所有改动仅保留在本地工作树，未提交、未推送、未部署、未创建 PR、未派发子线程；`references/` 未改动。

## 截图

以下截图均由 Playwright 在本地生产构建 Web、API、临时 PostgreSQL、本机模拟中台/COS、真实 FFmpeg/ffprobe 与 Chromium 中实际运行生成，位于 `.scratch/delivery/evidence/frame-03/`：

![上传续传与源就绪可定位](frame-03/01-upload-resumed-video-locatable.png)

![0.04166 秒命中帧 0 红帧与浏览器显示帧证明](frame-03/02-frame0-41.66ms-red-browser-proof.png)

![混入静态图、粘贴与当前帧共 3 张](frame-03/03-attachments-max-paste-current.png)

![红帧任务验图、登记、COS 上传与用量结算](frame-03/04-job-red-output-verified-registered.png)

![预览链接过期提示](frame-03/05-preview-expired.png)

![预览链接撤销后 410](frame-03/06-preview-revoked-410.png)

![0.04167 秒命中帧 1 绿帧与浏览器显示帧证明](frame-03/07-frame1-41.67ms-green-browser-proof.png)

![绿帧任务输出与附件标记](frame-03/08-job-green-output-verified.png)

![同名异内容上传 v2 蓝帧](frame-03/09-v2-uploaded-blue-browser-proof.png)

![打开 v1 历史原单重新鉴权读取红帧，当前 v2 源与附图不变](frame-03/10-v2-current-history-v1-red-preview.png)

![非法小数秒无法用整数时间基精确表示时阻止提交](frame-03/11-negative-time-not-representable.png)

![请求时间超出帧区间时阻止提交](frame-03/12-negative-out-of-frame-blocked.png)

![时间点落入映射空隙时阻止提交](frame-03/13-negative-mapping-gap-blocked.png)

![浏览器缺少 requestVideoFrameCallback 无法证明实际 PTS 时阻止附图](frame-03/14-browser-proof-unproven-blocked.png)
