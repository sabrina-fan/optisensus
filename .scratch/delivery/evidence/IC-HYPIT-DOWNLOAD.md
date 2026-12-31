# IC-HYPIT-DOWNLOAD · 画布助手成片下载

版本　`a170bc066ad6437900f3043ec72c577fdfa7a8c4` · 基线 `2a9ce232e` · [原票](../issues/IC-HYPIT-DOWNLOAD.md)

复跑　`pnpm build:business` 后运行下列定向检查。隔离 PostgreSQL 和平台模拟器使用合成账号与媒体，浏览器拦截外联。重项按批次使用串行锁。

结果　API 3 项、浏览器 5 项通过。两端使用同一合成视频和输出版本 v1，逐字节核对下载的河畔.mp4（8,695 字节）。取消无下载，过期后重取成功，拒绝撤权后再次取件。

## 依据和差异

第三批决定 H。只读核对 `references/InfiniteCanvas/portable/web/.next/static/chunks/app/(user)/hypit/page-18a02eff571b8f3d.js` 的点击下载、等待及保存动作。保留画布助手最近构建入口，在保存前增加签发和文件核验。首测独立页等不到下载事件，重开 API 回执缺授权编号，正式页过期后丢失下载入口。修复后可从原单重新申请。构建许可、价格、上传和运行环境限制保持原状。

## 入口和副作用

- 独立 HTML 由 `apps/web/test/ic-hypit-download.spec.mts` 在 `https://node.invalid` 加载实际业务客户端。正式 Next 页面从 `/ic-001/canvas` 进入画布助手，选择构建项目、最近构建、发布成功、下载 MP4。浏览器使用隔离站点映射，正式页使用本地登录和助手授权，构建回执与存储为路由夹具。
- 两端共用 `ic.hypitTransfer.transfer`，入口 `use-hypit-run.ts`，空对象 POST `/api/workbench/workspaces/{workspaceId}/workbenches/ic/projects/{projectId}/hypit/builds/{draftId}/transfer` 后 GET `{grantUrl}`。两条 coverage 指向专测。正式站只接受 HTTPS 同源或架构登记网关的 `/platform-api/v1/cos/grants/{grantId}` 单签名地址，保留回环夹具。存储请求无 Cookie、Authorization 和 Referer，禁重定向及缓存，测试关闭 trace。未完成、错版、错名称、过期、非受信来源、重定向、错 MIME、短文件和等长损坏均未触发下载。正式页过期、取消、重取、撤权共四次申请、两次取件、一次下载。
- API 专测用真实 HTTP、隔离数据库、合成发布回执与本机 TLS 存储。服务端按项目和账号读原单，核对来源授权、成片证明、资产版本及平台签发基址。重启后重签两次得到不同授权编号，版本、文件和原单一致。未完成返回 409，异账号与撤权返回 403，指定其他版本返回 400。只签发两次读授权，零写授权。浏览器未再次提交构建，无付费调用。另测 HTTPS 签发基址和授权路径，未连接真实平台。
- 回归本机助手预检、构建恢复、下载，以及改编页错版和过期拒绝、重开后单次下载。架构首检发现四项复杂度和函数行数问题，拆分校验和测试夹具后复验。IC-010、IC-013、SH-007 迁移门禁限已登记样例。全量验证由集成人执行。

~~~sh
(cd apps/api && node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 test/ic-013-hypit-runs-http.test.mts)
pnpm --dir apps/web exec playwright test --global-timeout=300000 --reporter=list ic-hypit-download.spec.mts ic-hypit-build.spec.mts business-fields-ic-entry.spec.mts -g 'IC-HYPIT-DOWNLOAD|IC-013'
pnpm typecheck
node tools/dev/business-api.mts
ARCH_BASE=2a9ce232e pnpm architecture
pnpm affected --plan
for key in IC-010 IC-013 SH-007; do pnpm migration:gate "$key"; done
~~~

## 证据与边界

取件树 `/Users/tongchong/Desktop/.optisensus-worktrees/third-1230/hypit/.cache/hypit/` 内的 `html.png`、`retry.png`、`cancel.png`、`react.png` 分别展示独立页、过期重试、取消入口与正式页成功回执。首败日志为 `red`、`api-red`、`react-red`、`architecture`，复跑见 `final-api`、`final-browser`、`final-types`、`final-clients`、`final-architecture`、`IC-010`、`IC-013`、`SH-007`。未运行原版、真实站点、真实 COS、生产或付费任务，未执行 Linux 构建沙箱。正式站跨域配置及真实文件仍待授权联调。

![html](ic-hypit-download/html.png)

![retry](ic-hypit-download/retry.png)

![cancel](ic-hypit-download/cancel.png)

![react](ic-hypit-download/react.png)
