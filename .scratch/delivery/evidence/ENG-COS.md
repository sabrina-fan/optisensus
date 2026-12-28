# ENG-COS · 中台存储驱动与隔离验收

版本　2026-12-26，业务仓 `32f89000`，中台 `f7a4459d`、`eb83efc2` 与 `3ac58508`。

结果　`in-progress`。仅使用本机临时 PostgreSQL、文件目录、回环 HTTP 服务和合成数据。没有向腾讯云发请求，也没有改动已部署的存储或 SCRM。

## 已验证

- 中台 `f7a4459d` 的 12 项传输测试覆盖签名、禁止覆盖、条件读取、Range 与错误处理。`eb83efc2` 增加驱动选择、写后回读、版本定位、重启恢复、引用保护和回退。未指定驱动时只写本地。选择 COS 后，配置或读写失败会报错。
- 初测中 2 项配置和 4 项存储测试失败，观察到无效配置仍被接受、未发往指定存储仍返回成功。增加读取期间内容替换用例后也复现错误。修复后存储 96 项、数据库 66 项通过。中台 `3ac58508` 进一步限制超大上传，超限返回 413。

复跑　在中台仓依次运行 `pnpm --dir platform/database build`、`pnpm --dir . platform:check`、`pnpm --dir platform/api exec vitest run --maxWorkers=2 src/storage` 及 `pnpm --dir platform/database exec vitest run --maxWorkers=2`。测试按工作台区分命名空间，核验分片中断后续传、重复确认、撤权及回退读取，不以真实账号测试。

## 2026-12-26 本机双仓复验

业务仓基线 `b6b26f3a`，中台基线 `b1dc0579`，包含本轮未提交改动。双仓各用临时 PostgreSQL。业务 API 通过服务身份调用独立中台 HTTP 进程，浏览器在中台同源测试页使用短时授权。中台用回环 HTTP 访问每轮独立 UUID 前缀的模拟桶。测试进程只交换合成公钥、测试身份、回环地址和计数。

- 首测复现了模拟桶接受伪造授权、PUT 缺少签名覆盖的私有 ACL、删除返回 204 但对象仍可读时误结清。模拟桶现独立验签并检查授权时长。中台按对象代次删除并用 HEAD 确认消失，失败保留待办。
- 启动时曾混淆权限拒绝和传输失败，登记前回读曾吞掉权限错误。修复后保持 MP-002 的可重试 503，使用脱敏原因，拒绝登记错误版本。默认本地、显式 COS、缺配置、回退读旧版本、过期、续签、撤权及引用保护均有定向回归。
- IC、CY、JM 各用合成账号和独立项目。Chromium 上传第一片后续签，旧授权返回 403。IC 首次写入后模拟丢失回执，业务返回 503，原会话重试成功。三台重复确认返回原版本，摘要一致，浏览器解码成功，Range 返回 206。只读用户能读、上传返回 403。换片和业务删除后旧引用仍能下载原字节。
- 清理前共 3 个作用域、6 个对象、0 个暂存文件。临时中台库销毁后，夹具按本次模拟桶清单逐个删除并 HEAD 回查，剩余对象 0。另用中台清理入口验证过期未完成分片从 1 个文件降到 0，跨环境、租户、工作台的同内容对象从 4 个降到 3 个，再逐域清至 0，待办 0。持有中的对象受保护。

![Chromium 同源测试页的实际预览和 Range 回执](ENG-COS.png)

### 复跑命令

中台仓执行 `pnpm --dir platform/database build`、`pnpm --dir . platform:check`、`pnpm --dir platform/api typecheck`、`pnpm --dir platform/api exec vitest run --maxWorkers=2 src/storage`（109 项）、`pnpm --dir platform/database exec vitest run --maxWorkers=2`（66 项），均通过。

业务仓执行 `pnpm --dir apps/api build`、`pnpm check`、`pnpm typecheck`、`pnpm --dir apps/api typecheck`、`pnpm contract:compare` 均通过。相邻中台仓、Colima 测试上下文和 Chromium 就绪后执行下列命令，分别通过 4 项（含父测试）和 10 项。

```sh
pnpm --dir apps/api exec node --test test/eng-cos-http.test.mts
pnpm --dir apps/api exec node --test --test-concurrency=1 --test-timeout=180000 test/asset-contract.test.mts test/assets-http.test.mts test/w7-upload-hardening.test.mts
```

全量检查阻断项。业务仓 `pnpm test` 的 Vitest 288/289，QA-FINAL 证据中的中台命令被工单检查判为未声明，影响暂存文档测试。`pnpm affected` 和 `pnpm verify` 在 Hypit 的 4 个未使用导出处停止。记录为 `.cache/verify/e376170cb2f146a587140b0af6806bc2` 和 `.cache/verify/48cfe9d5e4794c33a6d07f547cb45c3a`。

## 本机补验与首败

沿用上述两仓基线和未提交实现。按 pstack 行为测试和边界校验原则，先从存储服务和三台 HTTP 入口复现，再复跑。

- 切换运行前缀后，旧版本仍能签发读授权。现于签发、续签、凭授权读取和内部读回时核对位置和作用域。异前缀返回 403，授权记录和桶请求数均未增加。指定原位置的只读回退可续签并读取末尾 4 字节。
- 只读回退期间清理会先标记和删除旧云版本记录。现于标记、删除和待登记归档回收前核对可写前缀。回退和异前缀实例均保留原版本，原驱动恢复后完成清理。另验证解除持有后，即使桶暂拒删除，旧读授权已失效且无法续签。
- 原夹具缺少推进时钟的消息处理，首轮等待超时。增加受限时钟操作和统一资源清理后，IC、CY、JM 均在授权到期时返回 403，重新申请可读。越界 Range 返回 416 和空正文，只读成员上传、删除均返回 403。
- 每台另留一个未完成上传。首测汇总有 3 个分片文件。现推进至会话宽限期结束，运行中台定时清理入口，3 个上传已回收，暂存文件 3 → 0。此时 3 个作用域的 6 个正式对象仍在。临时库销毁后按模拟桶清单逐个删除并 HEAD 回查，剩余 0。截图与本轮实测逐字节一致。

最终复跑中台 `pnpm --dir platform/api exec vitest run --maxWorkers=2 src/storage` 19 个文件 111/111，业务 `pnpm --dir apps/api exec node --test test/eng-cos-http.test.mts` 4/4（含父测试）。中台 API 的 `tsc --noEmit`、业务 API 构建与类型检查、业务测试文件严格类型检查、两仓定向 Oxlint 和 Oxfmt、`pnpm contract:compare` 均通过。

本轮工作树全量 `pnpm typecheck` 被 `jm-happywan-profile.test.mts:179` 的 TS2739 阻断。`pnpm architecture --fitness` 6 个套件通过，另有 `qa-ai-file-asr.test.mts:310`、`jm-transcription-form.ts:138`、`jm-transcription-model.test.mts:420` 三处可维护性问题，ENG-COS 无新增项。

## 当前工作树并行复验

业务仓 `b6b26f3a`、中台 `b1dc0579` 加本地改动。按 pstack 从公开入口复验。业务资产网关仍转发 MP-002 客户端调用，中台存储边界检查通过。本轮未复现 ENG-COS 回归，仅补验收记录。

- 中台仓执行 `pnpm --dir platform/api exec vitest run --maxWorkers=2 src/storage`，19 个文件 111/111。覆盖驱动选择、配置及权限和网络错误、私有读写与签名、环境/租户/工作台/运行编号隔离、失败重试、引用保护、只读回退读取与清理保护。
- 业务仓执行 `pnpm --dir apps/api build` 和 `pnpm --dir apps/api exec node --test test/eng-cos-http.test.mts`，4/4（含父测试）。IC、CY、JM 经本机 HTTP 和 MP-002 验证续传、重复确认、短时授权过期与续签、撤权、只读角色和 Range 206/416。定时清理回收 3 个中断上传，暂存文件归零。3 个作用域的 6 个正式对象在临时库销毁后由夹具逐个删除并 HEAD 回查，剩余 0。新截图与 ENG-COS.png 逐字节一致。
- `pnpm --dir ../tc-agent-runtime platform:check`、中台 API tsc、`pnpm --dir apps/api typecheck`、业务测试单文件严格 tsc、两仓定向 Oxlint 严格检查和 Oxfmt 检查均通过。中台 11 个文件、业务 1 个文件。双仓 `pnpm contract:compare` 通过 7 份，MP-002 为 0.1.0。
- 业务仓首轮 `pnpm typecheck` 报 mp003-v31-contract.test.mts 只读写入等错误，复跑还报 hypit-sample-fixture.mts 和 tasks-policy-http.test.mts 类型错误。`pnpm check` 首轮 2 个文件格式失败，复跑为 7 个，另报 10 条类型风险和 task-store.ts:216 的 lint 错误。`pnpm architecture --fitness` 两次均在 no-cycles 停止，mp-003-contract-v3.ts 与 mp-003-contract-v31.ts 循环依赖。上述仓级门禁仍阻断。

## 2026-12-26 只读回退期间的登记与清理

双仓均在 `feature/sunwentong` 当前工作树，业务仓 `b6b26f3a`、中台 `b1dc0579` 加未提交改动。按 pstack 根因排查和行为测试原则，在回环模拟桶成功接收 PUT 后断开连接。首跑 `cos-store.test.ts` 失败 2/15，分片上传和受控写入切至只读回退后重试均返回 201。两处先查对象是否存在，命中后跳过了仅在 PUT 前执行的可写检查。现查询待发布对象与写入共用驱动和前缀校验。

- 只读期间两条路径均返回可重试 503，桶请求数和版本数均未增加。恢复原驱动后原会话重试并重复确认，每个对象只 PUT 一次、登记一次，原字节可读。已登记版本仍可在原位置只读回退时读取。
- 归档丢失回执并过宽限期后，回退和异前缀实例均保留待登记记录。原驱动删除被拒后再切换，待办仍为 1，桶请求数未增加。恢复原驱动及权限后对象和待办均为 0。
- 按上文复跑命令，中台存储 19 文件 113/113（含 COS 存储 16/16），数据库 66/66。业务资产 10/10，Chromium 回环 4/4（含父测试）。三台续传、旧授权拒绝、重复确认、预览、206/416、过期再申请、只读限制和换片旧引用通过。定时清理回收 3 个中断上传，暂存文件 3 → 0。临时库销毁后夹具按清单逐一删除 3 个作用域的 6 个对象，HEAD 回查剩余 0。设置 `ENG_COS_SCREENSHOT` 重采[三台同源预览](ENG-COS.png)。
- 业务 doctor、API 构建和类型检查、HTTP 测试单文件严格 tsc、中台 API tsc、双仓 7 份契约比较、定向 Oxlint 类型感知检查与 Oxfmt 均退出 0。中台覆盖 storage 目录和 3 个 cos-* 夹具共 42 文件，业务覆盖 eng-cos-http.test.mts。中台 `platform:check` 首跑另报测试格式，格式化后复跑仅余范围外 `platform/api/src/models/bailian-speech.ts:327:19` 的 no-unsafe-return，退出 1。

本轮仅用回环服务和合成数据。真实腾讯桶、CAM、浏览器 CORS、原生直传及真实撤权、清理和回退均未授权、未签收。

## 2026-12-26 独立复验与成品恢复隔离

双仓 `feature/sunwentong` 工作树含未提交改动，业务 `b6b26f3a`、中台 `b1dc0579`。Node 26.14.0、pnpm 11.21.0、TypeScript 7.0.2、Vitest 4.1.12、Oxlint 1.88.0、Oxfmt 0.59.0、Chromium 161.0.8219.4。仅使用合成样例、本机回环和 colima-optisensus 已缓存的 PostgreSQL 镜像。命令各限时 180 秒，使用同一个独立临时目录。

按 pstack 根因、边界、实际验证原则追查。基线存储 113/113、业务单跑三台回环 4/4，均退出 0。新增成品恢复回归首跑退出 1，选中 1 项失败，另 16 项未选。相同调用方切换 COS 运行前缀后，`findArchivedResult` 仍返回原版本标识和摘要。该入口只核对归属、状态与内容元数据，漏掉存储位置检查。未观察到跨前缀读取正文。中台 `archive.ts` 返回前复用 `assertReadable`，`cos-store.test.ts` 验证异前缀 403、原位置只读回退返回原版本，两次查询均不访问桶。定向复跑 1/1，退出 0。

以下命令修复后均退出 0。中台存储 19 文件 114/114，归档与 COS 专项 25/25（含重复覆盖的 COS 17 项）。业务资产 10/10、回环 4/4（含父测试）。类型检查、临时编译、两仓定向 lint 和格式检查（中台 42 文件、业务 2 文件）及各仓 `git diff --check` 通过。

```sh
# 从业务仓根目录执行，使用已安装的本地工具和已构建的两仓依赖
export TMPDIR="$(mktemp -d)" COREPACK_ENABLE_NETWORK=0 npm_config_offline=true
echo "export default {envDir:false,cacheDir:process.env.TMPDIR+'/vite',test:{testTimeout:120000,hookTimeout:120000}}" > "$TMPDIR/offline.mjs"
(
  cd ../tc-agent-runtime
  node_modules/.bin/oxlint --type-aware --deny-warnings platform/api/src/storage platform/api/test-support/cos-*.ts
  node_modules/.bin/oxfmt --check platform/api/src/storage platform/api/test-support/cos-*.ts
  git diff --check
  cd platform/api
  node_modules/.bin/vitest run --config "$TMPDIR/offline.mjs" src/storage/cos-store.test.ts -t 成品恢复
  node_modules/.bin/vitest run --config "$TMPDIR/offline.mjs" --maxWorkers=2 src/storage
  node_modules/.bin/vitest run --config "$TMPDIR/offline.mjs" --maxWorkers=2 src/storage-stream-archive.test.ts src/storage/cos-store.test.ts
  node_modules/.bin/tsc --noEmit -p tsconfig.json
)
pnpm run doctor
node_modules/.bin/oxlint --type-aware --deny-warnings apps/api/src/platform-assets-gateway.ts apps/api/test/eng-cos-http.test.mts
node_modules/.bin/oxfmt --check apps/api/src/platform-assets-gateway.ts apps/api/test/eng-cos-http.test.mts
apps/api/node_modules/.bin/tsc --noEmit -p apps/api/tsconfig.json
apps/api/node_modules/.bin/tsc -p apps/api/tsconfig.json --outDir "$TMPDIR/build"
(
  cd apps/api
  node_modules/.bin/tsc --ignoreConfig --noEmit --strict --target es2023 --module nodenext --types node --allowImportingTsExtensions --skipLibCheck --experimentalDecorators --exactOptionalPropertyTypes --noUncheckedIndexedAccess test/eng-cos-http.test.mts
  ENG_COS_SCREENSHOT="$TMPDIR/post.png" node --test --test-concurrency=1 --test-timeout=180000 test/asset-contract.test.mts test/assets-http.test.mts test/w7-upload-hardening.test.mts test/eng-cos-http.test.mts
)
cmp "$TMPDIR/post.png" .scratch/delivery/evidence/ENG-COS.png
git diff --check
```

回环使用业务现有 dist，网关、客户端和预览写入模块与临时编译结果去除 sourceMappingURL 后一致。IC、CY、JM 通过中台分片续传、旧授权拒绝、重复确认、预览与下载、Range 206/416、过期再申请、只读权限及旧引用保护。定时清理回收 3 个中断上传，暂存文件 3 → 0。夹具在临时库销毁后逐个清除 3 个作用域的 6 个模拟对象并 HEAD 确认剩余 0。重采截图与上图一致。真实桶、CAM、CORS、原生直传、真实撤权、回退和清理仍无凭据及外联授权，保持 `in-progress`。

## 2026-12-27 本机回环复跑

业务 API 的 `test:cos` 在独立快照首次缺少相邻中台路径。显式设置 `OPTISENSUS_RUNTIME_ROOT` 指向本机中台检出目录后 IC、CY、JM 及汇总共 4/4，耗时 11.53 秒。三台各自通过业务 HTTP 和 MP-002 读回模拟桶。回环模拟不要求配置真实密钥。真实凭据和域名未参与本次试验。

## 2026-12-27 本地确定性收口

业务仓基线 `367a2c7c`，中台基线 `9057a581`。仅使用合成 PNG、临时 PostgreSQL、回环 HTTP 和本地 COS 模拟器，没有真实凭据、外联或付费调用。

- 首跑 `pnpm --dir apps/api test:cos` 时，业务 API 已构建，但独立 worktree 缺少未入库的认证 Prisma 客户端，测试在启动前失败。补上数据库构建前置后，该命令可从干净生成物启动。
- 取消 `OPTISENSUS_RUNTIME_ROOT` 后复现默认定位失败：嵌套 worktree 的原相对路径指向不存在的中台目录。现按显式变量、仓库相邻目录、Git common dir 对应主仓相邻目录依次定位；显式变量无效时不静默改用其他目录，并给出可操作的缺夹具错误。
- 三台回环测试在每个上传第一片后验证：立即续签撤销旧上传授权；再推进时钟使新授权过期，确认旧链接返回 403；仍在上传会话有效期内再次续签并完成剩余分片。随后继续核对预览、Range 206/416、授权过期、撤权与引用保护、只读成员、重复确认、换片旧引用、中断分片清理和逐对象零残留。
- 无 `OPTISENSUS_RUNTIME_ROOT` 的执行命令 `pnpm --dir apps/api test:cos` 通过 5/5（新增根目录行为用例、三台回环主测试及 IC/CY/JM 子测试）。新截图与原 `ENG-COS.png` 逐字节一致，SHA-256 为 `9e487a494e478ecf3495a23d0a0b3e3c32c2b36067301edd65949575c581c2dc`。
- 独立中台 worktree 在 `9057a581` 执行 `pnpm --dir platform/database build`、`pnpm --dir platform/api exec vitest run --maxWorkers=2 src/storage`，21 个文件 119/119 通过；覆盖显式驱动与无静默回退、环境/租户/工作空间/运行前缀隔离、续传、临期续签、撤权与持有、只读回退和清理。
- 业务 API 类型检查、单文件严格类型检查、类型感知 Oxlint、Oxfmt 与 `git diff --check` 均退出 0。
- `pnpm verify` 在无关的 knip 检查停止，仅报出 `JM_REFERENCE_ROLES`、`CreationRankingEntry` 与 `PopostDub` 三个未使用导出；工作区文件/格式检查通过。上述文件不属于 ENG-COS，未改动，完整失败记录在 `.cache/verify/e087c30a7b6642b5ac1625edd2173b5f`。

真实腾讯云 COS 桶、CAM 最小权限、浏览器 CORS、原生直传、真实撤权、真实回退及桶生命周期清理仍缺外部凭据和环境授权，未纳入本轮通过项，ENG-COS 保持 `in-progress`。

## 2026-12-27 真实 COS 配置与权限边界

负责人授权真实腾讯云 COS 联调，并最终明确 Optisensus 对象目录为 `recordings/optisensus/`。以下只登记配置位置和变量名，不记录任何配置值：

- 本机候选 `/Users/tongchong/Desktop/tc-agent-runtime/.secrets/platform-cos.env`，权限 `600`，包含 `PLATFORM_STORAGE_DRIVER`、`PLATFORM_COS_BUCKET`、`PLATFORM_COS_REGION`、`PLATFORM_COS_PREFIX`、`PLATFORM_COS_SECRET_ID`、`PLATFORM_COS_SECRET_KEY`。三处核对后只把 `PLATFORM_COS_PREFIX` 调整为最终目录，其他行未改。
- macOS 钥匙串服务 `tc-agent-runtime.platform.cos`、账户 `optisensus` 条目存在；未回显或复制值。
- 独立中台候选 `/data/tc-ai/platform-api/config/platform-cos.env`，权限 `600`；只同步修正 `PLATFORM_COS_PREFIX`，更新后与本机候选字节一致。未启用现有 SCRM、`/data/tc-ai/runtime` 或线上共享配置。
- 本线程独立运行编号为 `engcos-20261227-673464cf`，真实 COS 逻辑前缀为 `recordings/optisensus/engcos-20261227-673464cf/`。该运行没有创建真实对象。

独立中台基线 `9057a581`，业务仓基线 `a7405de6`。首次启动在数据库就绪后以 `storage_config_invalid` 退出，存储层只给出固定的“对象存储传输失败”。脱敏诊断确认本机透明代理把固定 COS 域名解析到 `198.18.0.0/15` 特殊用途地址类别，通用出站策略拒绝该类别；同一解析结果指定给固定提供商域名后，TLS 握手和主机名校验通过。现只允许由已验证桶名和地域构造的 COS 客户端显式接受特殊地址类别，仍固定解析结果并校验 TLS，回环、私网、链路本地和保留地址继续拒绝。新增行为测试首跑 1/64 失败，修复后出站网络与 COS 传输 76/76；存储与出站网络全套 22 个文件 183/183；平台检查全部通过。

真实本线程只读探测结果如下，均未输出桶名、地域、凭据或签名地址：

- 固定 COS 域名：未签名 `HEAD` 为 403；隔离前缀内不存在对象的签名 `HEAD` 为 404，证明请求已到达目标桶且私有读边界生效。`GetBucketLocation` 为 200。
- 按负责人追加要求，分别在 `recordings/` 和 `recordings/optisensus/` 下取一个随机且不存在的对象做签名只读探测：两处 `HEAD` 均为 404（无响应体错误码），`GET` 均为 404 `NoSuchKey`。只发送 `HEAD`/`GET`，未执行 `PUT`/`DELETE`，未创建任何对象。
- `GetBucketVersioning` 为 403 `AccessDenied`，`GetBucketCors` 为 403 `AccessDenied`，`GetBucketAcl` 为 403 `AccessDenied`。因此无法只读确认桶是否未开启版本控制，也无法核对已配置的浏览器来源。
- 隔离前缀内不存在对象的签名 `DELETE` 为 403，随后 `HEAD` 仍为 404。携带本机隔离来源的 `OPTIONS` 与带来源的签名 `HEAD` 均未返回任何 CORS 允许头，`OPTIONS` 为 403。
- 本线程因为版本控制状态未知且逐对象删除未获授权，没有发送真实 `PUT`；本线程独立运行创建 0 个 COS 对象。主线程随后依负责人要求，用本机 `platform-cos.env` 在 `recordings/` 与 `recordings/optisensus/` 各写入一个隔离探针并回读：两个 `PUT` 均 200，`HEAD` 均 200，`GET` 均 200 且字节一致，`Range` 返回 206，随后 `DELETE` 均 403 `AccessDenied`，删除后 `HEAD` 仍为 200。该结果证明对象写入和读取权限在 `recordings/` 两个子范围可用，但删除权限不可用。
- 主线程探针留下的两个已知残留键为 `recordings/_optisensus-permission-probe/20261227131548-4d0b1ffd/probe.txt` 和 `recordings/optisensus/_permission-probe/20261227131548-4d0b1ffd/probe.txt`。因 `DeleteObject` 为 403，本工单保留这两个键，不对它们重试删除，也不按任何前缀批量删除；未触碰 catcut、`/data/tc-ai/runtime` 或 SCRM。
- 负责人于 2026-12-27 确认：删除权限缺失不影响隔离测试，后续真实探针统一放入 `recordings/optisensus/<purpose>/<唯一 runId>/` 并逐对象登记，允许保留，不重试删除，也不按前缀清理。该测试口径不把 `DeleteObject` 记为已验收，也不绕过平台启动的版本控制检查；完整产品链路仍受 `GetBucketVersioning` 与 CORS 403 阻断。
- 收口时已删除本机测试私钥与运行元数据、远程独立运行目录，并销毁独立数据库和临时所有者角色；回查进程数 0、计划端口未监听、数据库与角色均 0。独立中台候选配置文件保留，仅含已按要求修正的配置，不随临时运行目录删除。

复跑命令（均限时并通过）：

```sh
pnpm --dir platform/api exec vitest run --maxWorkers=2 src/models/outbound-network.test.ts src/storage/cos-http.test.ts
pnpm --dir platform/api exec vitest run --maxWorkers=2 src/storage src/models/outbound-network.test.ts
pnpm --dir platform/api typecheck
node platform/scripts/check.mjs
```

## 2026-12-27 · 浏览器直传与授权边界

业务仓 `9322ea2f`，中台 `ea9f773e`。MP-002 两仓已锁定 0.2.0，SHA-256 为 `68ee6c60eb13569844df30729ad9a5b66baf594e62b63120ff07d53493a5d162`。仅在开启台端直传且浏览器明确声明 `x-upload-client: browser` 时走准备、授权、PUT、回读验证、确认。临时授权为 60 秒，校验失败、失效或超时不能静默改走代理。其他调用方沿用原有入口。

**本机回环**　中台数据库产物过期时 7/9，报 `tx.listDirectDisposals is not a function`。重建后 9/9。切换成由入口先构建指定中台，补了过期重建及失败停止验证。业务仓执行 `OPTISENSUS_RUNTIME_ROOT=/Users/tongchong/Desktop/tc-agent-runtime OPTISENSUS_TEST_REPORTER=spec pnpm --filter @optisensus/api test:cos` 共 11/11。Chromium 使用正式分片客户端，IC、CY、JM 各 22 次模拟桶预检返回 204。核对来源、方法、头、摘要损坏 400 不登记、只读续签 403、旧签名不可复用、续传、重复确认、Range 206、撤权、回退和代理兼容。回收后本轮残留为 0。见[模拟桶浏览器实测](ENG-COS-direct-loopback.png)。

**腾讯云实测**　用现有新桶与 CAM 凭据，只访问本项目本轮随机子目录。去掉会代答预检的浏览器拦截后，`http://localhost:3000` 和 `http://127.0.0.1:3000` 对真实桶的 OPTIONS 都返回 403，错误为 `PreflightMissingAllowOriginHeader`。此前拦截生成的 204 不算真实桶证据。

| 目录，均在 `recordings/optisensus/` 下 | 结果与留存 |
|---|---|
| `browser-cors/20261227140844-340e045e/` | `signed-control.txt` 为 34 字节合成文本，签名 PUT、HEAD、GET 均 200，Range 206，字节一致。按授权保留。两个预检失败的 `native-0.txt`、`native-1.txt` 均复核为 404。 |
| `sts-grant/20261227142854-0d36bcaf/` | 请求限于 `no-write.txt` 的 60 秒临时授权，PostBucketSTS 200，成功解析。未写入，不能据此声称临时密钥已完成 PUT。 |
| `qa-shared/qaload-261227-4f725ac6/` | 独立测试中台在版本控制预检时返回 `storage_config_invalid`，未进入对象写入。 |

**留存与清理**　加上上文两个旧探针，目前已登记 3 个保留对象。真实验收默认采用 `QA_SHARED_COS_CLEANUP=retain`，回读核对前缀、归属与摘要，不启用删除凭据。只有显式选择 `delete` 才跑逐对象删除和二次零残留核验。任何模式均不得按桶或公共前缀批量清理。

## 早期阻断（后续见三台正式浏览器直传）

当时，真实桶的版本控制状态和来源规则尚未核实，未修改桶策略。需先满足中台读取版本状态及浏览器跨域要求，再在独立子目录完成三台真实分片、续传、确认、读取、换签、撤权及回退。ACL、CORS 查询与删除仍为 403。删除权限不影响获准的隔离留存测试，产品清理能力仍待验。保持 `in-progress`。

## 三台模拟桶复测（2026-12-28 UTC）

业务 `73df22a6` 与中台 `e818e38d`。构建两仓后设置 OPTISENSUS_RUNTIME_ROOT，执行 `pnpm --filter @optisensus/api test:cos`，11/11 通过。覆盖代理上传和浏览器直传、只读权限、替换及删除保护。三台直传均读回 206，范围为 2–5/1158。每组核对 3 个作用域及 6 个对象，3 个中断会话全部清理，剩余对象和文件均为零。见[本地浏览器直传记录](qa-final-1228/cos-local-range.png)。此证据限于回环模拟桶，真实桶的授权、CORS、删除和版本控制仍待验。

取消执行另有[未登记结果的保留风险](QA-RUNTIME.md#取消后未登记的写入)。模拟桶零对象时，私有暂存卷仍可能保留待补登记的字节。两类存储需要分别验收。

## 三台真实代理留存

2026-12-28 UTC，业务 `e68a6710`、独立验收中台 `51dd2866`（含 `719d71a3`），TLS，测试身份。标准 COS 启动前版本检查、桶跨域规则读取、两来源预检仍为 403。保持原桶策略。显式开启独占前缀代理留存，关闭直传。服务器候选配置与本机文件摘要一致，钥匙串读回超时，运行使用服务器候选配置。

本机合成先验通过。远端批次 `cos8d27efddabef` 各台一张 4×4 PNG，均为单分片。首次确认 201，重复确认 200 且同版本。预览 200 与全文摘要相符，Range 5–16 返回 206，跨台六个方向的 18 项均拒绝 403。六个持有释放成功，出箱待办为零。释放持有后项目仍可申请读授权，撤销工作台权限后 3/3 拒绝。未验证在途短链即时失效。

|工作台|字节|版本|SHA-256|
|---|---:|---|---|
|IC|87|`av_b2601d02-b14f-4fdd-83ad-58a1b73ad632`|`18584fe63dc376d43ee575c5d18b76c06faa25a5c404a1f095f4b498ee12583d`|
|CY|88|`av_dbfab3f1-ff10-44db-ad17-f50dca5c2e03`|`3e66e1555d9ec5728eed46fcff2cfdeeea6bd949f9a37cf4bec10d6fdf26f94b`|
|JM|87|`av_af170b03-2264-47c2-9af2-7ebdff9383c1`|`aa17b78792bdf02413a572bd8b15878af5b93425af4f0a4ab7ce122d7d3f7758`|

验收机专用配置目录内的 `retain-manifest.json` 记录版本和对象键。按三条登记记录，另用同版客户端加载 local 回退配置和旧对象只读选项。三件 HEAD 200、GET 200、Range 206，大小、摘要和切片一致。未切换运行服务。三件共 262 字节仍在云端，未发送删除请求。未验证浏览器原生直传、真实多分片恢复、整服务回退或物理回收。

中台仓库的 `platform:verify` 脚本在 `719d71a3` 通过，数据库 74、API 1078、媒体 162、冒烟 11。后续仅补配置说明及示例。业务 `8426c5b2` 与中台 `51dd2866` 契约 10 份一致，`pnpm formal` 通过。

## 真实代理分片续传

业务 `e68a6710`、中台 `51dd2866`。本机模拟与远端验收均首跑通过。第二批 `res22bdb5318efc` 仅 IC 一张 5,310,441 字节合成 PNG，版本 `av_60332e16-4781-41f7-9e7f-254e55c53515`，SHA-256 为 `b248ea9b2bfef3ddd941b7e6da0d5ad99d18963023e7479f491b99f82e943415`。

首片 5 MiB 后重启本机业务 API，原会话首片序号、大小和摘要不变。所有者续签 200，旧写授权 403。仅续传尾片，确认 201、重放 200，版本相同。整图与 5,242,848–5,242,911 跨片字节相符。只读成员读取 206，续签与删除均 403。两项持有均释放，待处理为零。撤权后两身份申请读取均 403，已签读地址到期 403。未验证片内断流或中台重启。

按验收机专用配置目录的 `retain-resume-manifest.json` 再用只读回退客户端核验，HEAD 200，全文 200，跨片 206，摘要和切片一致。两批累计保留四件合成对象，共 5,310,703 字节，无云删除请求。

### 真实代理对象匿名访问复核

对上述两批四件已留存合成对象分别发起无签名 HEAD 和 GET，8 次均返回 403。相同对象经授权回读的摘要与区间校验见上文。沿用当前读写权限，未新增桶权限，未发删除请求。该结果不覆盖浏览器直传、运行服务整体回退或云端物理清除。

## 三台正式浏览器直传

2026-12-28 UTC，批次 `du8ec9b9623b62`。业务 `6327074e` 生产构建，合成账号、本机临时 PG 和 Chromium，连接异机独立测试中台 `51dd2866`。前一代理验收实例未切换。新实例独立数据库和随机前缀，启用 DIRECT_UPLOAD，关闭 PROXY_RETAIN。测试域名通过 SSH 隧道接入，校验证书域名，浏览器固定专用公钥。浏览器通过受限网络代理连接实际 COS，未代答预检。中台只为获准的两个本机页面来源提供授权 GET 跨域头，其他来源无头。

配置阶段报告版本未开启，版本和来源查询均返回 200。两个获准来源的桶预检均为 200，未授权来源 403。本批正式上传页面来源为 `http://127.0.0.1:3000`。真实桶 OPTIONS 和 PUT 各四次 200，准备和确认各四次 200，无分片发往业务或中台代理。每台初始化一次，完成 201、业务重复确认 200，各一个版本。整件读回 200，以下区间 206，逐字节和整件摘要相符。撤销工作台授权后三台申请新读授权均 403。

| 正式入口 | 字节 | 区间 | 版本 | SHA-256 |
|---|---:|---|---|---|
| IC-007 参考图 | 3041 | 3–24 | `av_ad00d6de-0cda-49f4-9345-efbed0fb45be` | `dd8ffb7f2005ff6c0cfa0c07977a3a733bdf835c9693ead9d83314df298e88fa` |
| CY 取帧批注 | 5275648 | 5242869–5242890 | `av_02461eb0-38ae-4342-a552-c7758c83c143` | `6afbe60ab8ded60aa026d44fb12d087f4814526150b58a513f28b787b3a473d3` |
| JM-004 对标视频 | 2948 | 3–24 | `av_8877fd4b-f3ad-474f-95f8-34271eff99ae` | `531078453a35434ca6a29d5c33a74e37e712b0bb475e8d8a62dd809856c8c209` |

CY 首片 5 MiB 后拦截第二片首次准备请求。[刷新后重选同一文件](eng-cos/cy-resume-6327.png)，核对首片摘要，原编号续签一次，仅补 32768 字节。IC 和 JM 本批是单片。未核片内续传或换片后旧引用。

首轮 IC 创建会话 503，远端无上传记录。切证时间重合，守卫的一次拦截早于初始化，缺少底层异常，无法唯一归因。合成授权预检另证实正式 Web 拒绝 HTTPS 回环 IP。专属域名与证书就绪后完成本批。CY 自动视频读取和模型目录 503 由测试守卫拦截，本机放行模拟授权 GET 后视频 206。未签远程播放器、旧读链接立即失效或模型调用。

## 直传实例回退

停止新写入，切换同一服务至 local，保留原位置并启用 READ_EXISTING，关闭直传。核实进程配置后，按三台原测试服务身份和原命名空间分别读回。切换前后三个版本、摘要与大小均相同，整件 200、Range 206，异命名空间申请与无签名读取均 403。新写的 68 字节合成 PNG 在本地 final 目录，读回一致。此处使用测试服务身份，业务端撤权反例另见上文。

仅按本批版本与持有编号释放五项引用，均返回 200。数据库无未完成上传。云端版本三件、临时分片四件，各组 5,281,637 字节，合计 10,563,274 字节。逐键签名 HEAD 7/7 返回 200，匿名 HEAD 7/7 返回 403。四个分片仍有清理待办，保留验收机私有清单 `direct-1228/object-checked.json`。未授予删除权限，未发云删除请求。物理清理和零残留未签收。原始审计见验收树 `.cache/cos-direct-6327/report.md` 及主树 `.cache/uat-delivery-1228/direct/`。

## IC 和 JM 真实同单续传

2026-12-28 UTC。旧版 `6327074e` 已在本机复现两台刷新重选后重新初始化并重送第一片。业务 `5f272e0c` 汇合 `0dd5fca8`、`268d26d8`，采用共用分片核验逻辑。仅手动重选同一个文件时申请续签。按当前账号、空间、项目和任务区分，同一标签页每个作用域只保留最近一次未完成的编号和文件指纹。重选时核对完整摘要和已存分片，确认成功后清掉对应编号。授权过期与整个上传会话终止分开处理。明确终止后，用户下次主动选择才会新建。禁用会话存储时无法跨刷新恢复。

正式入口的八项合成浏览器回归通过。首败还包括连点重复请求身份、旧编号无法清除、切换任务后迟到的身份响应仍可开始上传。覆盖换账号、项目和任务隔离，同名异件、错片、降级、只读、过期、撤权与迟到响应。三台模拟桶验收 11/11。架构检查曾报告共用方法复杂度 12，拆分单片校验后零新增债务。主树构建、check、test、affected 全量、十份契约和 formal 通过。独立树执行契约比对须显式传入中台 platform 目录。

独立验收机使用 `51dd2866`，中台主线 `f330ec60` 仅补部署说明。批次 `rese3862fee82a6` 使用新库和专属前缀。两台首片各 5 MiB，阻断下一片准备请求，刷新并重开后主动重选原文件。各初始化、续签、完成一次，上传号不变，仅补尾片，成功后标记清零。真实 COS OPTIONS 和 PUT 各四次 200，代理 PUT 为零。重复确认 200 同版本。跨片 5242869–5242890 区间均返回 206，22 字节逐字节一致。撤权后两台新读申请均 403。模型目录只读 17 次，空目录下 JM 重开同稿，未派模型任务。

| 入口与实图 | 字节 | 尾片字节 | 版本 | SHA-256 |
|---|---:|---:|---|---|
| [IC 参考图](eng-cos/ic-resumed-5f27.png) | 5273559 | 30679 | `av_fb36538a-b77f-47fe-a97b-2ef1d96b0e7c` | `f6cc4cba5525eeded7bee7061739142f1c24f3f5476df9b0fd7dfff2a275fc3b` |
| [JM 对标视频](eng-cos/jm-resumed-5f27.png) | 5275648 | 32768 | `av_8b0df2f7-f277-49e0-b860-9d8538663a85` | `911d8b36fe13e4fafd5bb2d5b3268fa7833f7db6c86763503ae488a7f4b0e56b` |

回退前后两版均完整读回 200，原摘要及跨片 Range 一致，异空间签读与无签名请求 403。三项持有全部释放，无未完成上传。两个版本与四个分片逐键签名 HEAD 200、匿名 HEAD 403，留存 21,098,414 字节。私有清单在验收机 `resume-1228/object-checked.json`。原始证据见联调树 `.cache/eng-cos-18764/` 和主树 `.cache/uat-delivery-1228/resume/`。

两批真实直传共五个版本、八个临时分片，31,661,688 字节。八项持有已释放，八个分片清理待办保留。数量不含早期权限探针和独立代理留存样本。未发云删除请求，未验生产清理、换片后旧引用及完整远端播放器。

## 远端播放器和换片引用

2026-12-28 UTC，业务 `d8e69d6c`，独立中台 `51dd2866`。本批只启用原直传实例的回退 API，现场核对 local、READ_EXISTING 开、DIRECT_UPLOAD 关，未启动清理 Worker。18744 代理留存实例不变。

### 真实云端旧版本

复用 `du8ec9b9623b62` 的三个原版本和原测试身份。只申请预览授权，未重新上传。首次浏览器取图失败，进一步定位到 Chromium 访问版本页即报 ERR_CONNECTION_CLOSED。相同 TLS 与域名在 Node 直读返回整件 200、Range 206。浏览器改经仅接受验收主机 18754 的 CONNECT 隧道，校验专用证书指纹，实现端到端 TLS。根因未唯一确定。

使用 Chromium 的独立预览页，来源为已配置的本地 3000 端口。浏览器原生图片解码和视频播放直接读取远程授权 URL。页面不复用上次业务授权。每台核对整件字节、SHA-256 和 20 字节区间，CY 跨 5 MiB 边界。视频等到 ended 再取实际帧数。旧授权到期后由服务端探针重读，再按同版本申请新授权。

| 实图 | 原件字节 | 实测 | 整件与区间 | 过期后与新授权 |
|---|---:|---|---|---|
| [IC](eng-cos/remote-ic.png) | 3041 | 图片 400×400 | 200、206 | 403、200 |
| [CY](eng-cos/remote-cy.png) | 5275648 | 320×240，50 帧，2.04 秒 | 200、206 | 403、200 |
| [JM](eng-cos/remote-jm.png) | 2948 | 320×240，50 帧，2.04 秒 | 200、206 | 403、200 |

全部新授权仍返回原摘要。此处为真实存储与浏览器媒体链路，未通过已回收的业务库复建原项目，不能替代正式工作台自动预览或同一项目换片的端到端验收。

### 独立回退环境换片

批次 `rev1eb688aa8a`，本机正式业务 API、临时 PG、新合成账号与三台独立命名空间，异机中台私有卷。每台连续上传两件同名不同摘要的素材。IC 使用 PNG，CY、JM 使用 MP4。只在第二次确认时指定第一版所属资产。三台均验证以下结果。

1. 当前版本是第二版，历史顺序为第一、第二版，项目引用仍锁在第一版。
2. 按第二版摘要显式替换引用后，引用变为第二版。切换前后分别从两版申请授权，整件 200、区间 206，逐字节匹配最初输入。
3. 业务删除素材后，被项目持有的第二版仍可按授权读取。撤销工作台授权后，申请同一版本读授权为 403。
4. 释放本批剩余三项引用。独立库只读复核，六个新版本分属三个命名空间，六种摘要，共 10,898 字节。此前五项和本批十二项持有均已释放，十次上传均 ready。新版本留在验收机私有卷。

本地脱敏日志在 `.cache/uat-delivery-1228/player/{verified,swap}.log`。已停止本批 TLS、API 和临时库，卸下单端口转发。此次没有新增 COS 对象或删除请求。首批四个云片待办未变，与续传批合计仍为八片。桶 ACL、云端物理清理和同一次云存储换片全程仍待验。

## 测试数据留存决定

2026-12-28，用户决定保留联调对象和分片，不申请 DeleteObject，不以测试残留阻断验收。沿用各批隔离前缀及清单，包括代理留存四件、直传两批五个版本与八片，以及早期探针记录。保留待办原状，不发清理请求。该决定仅覆盖测试数据，生产生命周期、跨租户隔离、引用保护和授权时效要求均不变。

[三台直传](#三台正式浏览器直传)、[续传及失败重试](#ic-和-jm-真实同单续传)、[只读和撤权](#真实代理分片续传)、[过期与引用保护](#远端播放器和换片引用)分别核验。物理回收只在模拟环境验证。

<a id="close-1228"></a>

## 2026-12-28 · c80d5e44 证据复核

版本　9322ea2f 与 ea9f773e 的历史直传记录，另核本机补验。

复跑　按报告分台复验模拟桶版本、Range、撤权后新签发及到期读取，补片内中断和中台重启。

结果　已有三台真实直传、跨片刷新及尾片续传。IC/JM 本机预览和传输 200/206，新授权撤销后 403，已签短期 URL 仍可能有效。JM 未挂载播放器，片内断流及重启下正式页面恢复仍未验。ACL 和真实云站联验另列。遵守留存决定，不删除本批对象及分片。

原始记录　../qa-web-regression-1228/.cache/eng-cos/report.md 第三、四节。

相邻工作树路径以业务仓工作树根目录为起点。

## 2026-12-28 · 正式页片内断流复验

业务 `work/eng-cos-close-1228`，基线 `563275f5`，中台 `01125c86`，MP-002 0.2.0。仅修正 ENG-COS 客户端测试夹具。工单保持 `in-progress`。

### 云端只读复核

- 复用主树 `.cache/uat-delivery-1228/{direct,resume}/head-direct.log`、`player/{verified,swap}.log` 和上文留存记录。首批 3 版 4 片、续传批 2 版 4 片，13 项签名 HEAD 200、匿名 403。真实 CY 续传来自首批，第二批只有 IC、JM。远端独立播放器及私有卷换版仍按原层级记账。
- 本机中台候选配置前缀核对为 `recordings/optisensus/`。用中台客户端核验未开启版本控制通过。签名 GET versioning 200、cors 200，来源为 `http://localhost:3000` 和 `http://127.0.0.1:3000`。此前复核报告第四节的“版本开启”有误。GET acl 403 AccessDenied，仍缺桶管理员只读 ACL、桶策略与最小权限审计回执。
- 本机 18754、18764 均无监听，历史测试库的业务项目已回收。不能按既有验收脚本核对专用证书、指定中台版本与 workerReady。云端复验需恢复获准的隔离入口、测试身份和项目映射，单独安排可重启实例。本轮没有申请临时云授权，没有云端写入、删除、规则更改、线上切换或付费请求。保留清单不变。

### 本机隔离实测

生产构建 Web 和业务 API、Chromium、临时 PostgreSQL、中台存储 HTTP 服务和回环模拟桶。合成 PNG 或 MP4 加随机填充，每件 5,767,168 字节。浏览器仅连本机，测试 TLS 转发将模拟桶地址映射到合成域名，回送模拟桶时恢复原 Host。只在本机模拟传输，不计入真实 COS。

先让第一片 5 MiB 确认，模拟桶前的 TLS 转发收到尾片部分正文即断开连接，持续到上传报错。关闭中台 HTTP 服务与数据库连接，保留同一库、存储目录和模拟桶，重新构造存储服务并监听新端口。刷新原标签，JM 重开原稿，重选同一文件，CY 点击续传。断言只初始化一次、续签后上传号相同且仅有首片，首片摘要一致，完整转发的 PUT 仅为 5,242,880 和 524,288 字节各一次。此处覆盖服务重建，未杀掉宿主进程或重启主机。

| 入口 | 两次断开前收到的尾片字节 | 下载文件与完成回执的 SHA-256 |
|---|---|---|
| [IC 参考图](eng-cos/ic-done.png) | 15159、16384 | `7fc027c80b921de8308f00628d7ddda015cc4a0c7a2426a4c0cc3b0ff72ba50d` |
| [CY 待续传](eng-cos/cy-pending.png) | 15161、16384 | `b556e7724930b7259e083100cee235cf844e17924ec5a511d31a776fca97630a` |
| JM 对标视频 | 15159、16384 | `f6ac1de8fe8f23ac3d95d22e09bbb8a5581787e88386c2001f5d76c382e506bb` |

三台初始化 201、续签 200、完成 201、重复确认 200。IC、CY 重放版本号相同，JM 重放核对对标摘要。preview 与 transfer 指向同版本，跨片 5242869–5242890 返回 206 且 22 字节相符。浏览器通过测试脚本使用 transfer 读取 200，触发下载并核对落盘文件，未验证页面专用下载按钮。撤销工作台资格后两类新签发均 403，已签 preview 立即读仍为 206，到期后 403。

[CY 正式页源播放器](eng-cos/cy-done.png)经同源 video 路径播放至 ended，320×240、50 帧。截图同时显示 PROBE_FAILED，本次只启用中台存储服务，未核准素材定位或取帧。IC 正式页显示参考图文件与版本，未内联解码。JM 自动申请读授权 200，无转写内容，播放器数为 0。未请求转写。三台云端正式页恢复、同项目换版和完整预览仍未签收。

本工作树临时探针位于 `.cache/eng/{play.mts,front.mts,runtime.mjs}`，不含真实配置。指定 OPTISENSUS_RUNTIME_ROOT 为本机中台路径，测试证书限本机。分别执行 `node .cache/eng/play.mts jm` 与 `node .cache/eng/play.mts cy ic`，均退出 0，日志为 `.cache/finaljm.log` 和 `.cache/finalcy.log`。脚本及原始日志仅在本机留存。

### 首败和复跑

- 探针首轮在准备分片前连接关闭，改用只通往本机两个合成域名的 CONNECT 转发。单次断流被 Chromium 自动重试，改为持续断开到页面提示失败。JM 首次因模型目录 503 无法重开，改用空目录，再等待原稿 v1 和文件输入可用。CY 浏览器可访问的测试域名在业务 API 取视频时返回 503，改由本机中台为读请求签发回环地址。未放宽正式 Web 授权校验。
- `apps/api/test/eng-cos-client.test.mts` 首跑 2 项在权限检查抛 TypeError。旧夹具只提供 role，缺少按开通 ID 索引的 grants。改用现行 admin、viewer 和开通记录，补三台仅持旧开通授权时拒绝续签且不请求中台。单文件 5/5。另 5 项素材 HTTP 首跑遇到 Docker 地址池耗尽，未清理他人资源。复跑 `cd apps/api && node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 test/eng-cos-client.test.mts test/asset-contract.test.mts test/assets-http.test.mts test/w7-upload-hardening.test.mts` 15/15，退出 0。
- 根目录 `pnpm --filter @optisensus/api test:cos` 11/11，`cd apps/web && node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 test/eng-cos-direct.test.mts` 13/13，均退出 0。三台历史引用由回环测试核对换版、原引用和旧版下载。未复建同项目云端换片。
- 初次 doctor 缺原型与 Python 环境，离线安装后 `pnpm run doctor` 通过。根目录无 build 脚本，`pnpm -r build`、`pnpm typecheck`、`pnpm check`、`pnpm contract:compare ~/Desktop/tc-agent-runtime/platform`（10 份）均退出 0。`verify drift` 无基线，`pnpm verify quick` 退出 0，记录 `.cache/verify/bb84d053ce6943f580f872efb7a0c40a/`。full 仅预演，`tools/migration/contracts.mts` 会执行原版函数，按本轮限制未运行。
- `pnpm architecture --fitness` 改动前后均退出 1。37 项架构测试通过，唯一新增债务在范围外 `contracts/mp-005/contract.test.mts:446`，max-lines 419 行。未更改基线。

## 2026-12-28 · 模型可验范围收口

版本　92b99745（工作树 1d9313ba 同补丁，基线 563275f5；中台 01125c86）。

复跑　生产构建 Web/API、Chromium、临时 PostgreSQL、中台存储 HTTP 服务与回环模拟桶；`pnpm --filter @optisensus/api test:cos` 11/11、资产与鉴权定向 15/15、Web 直传 13/13、`pnpm check`、`pnpm typecheck`、`pnpm contract:compare` 与 `pnpm verify quick` 通过。

结果　IC、CY、JM 正式页在模拟桶完成片内断流、存储服务重建、同单续传、重复确认不增版本、预览与 Range、下载摘要和撤权；CY 正式页播放至结束，50 帧。历史引用与换版由回环及独立私有卷环境覆盖。真实桶 ACL 只读审计、真实云正式页自动预览、同项目云端换版与专用下载仍属外部条件，已列入人工验收清单；本次不声称真实云闭环或物理删除。

原始记录　`.cache/archived-worktrees/20261227-real/eng-cos-close-1228/`，以及本文件上文各节和 `.scratch/delivery/evidence/eng-cos/` 截图。
