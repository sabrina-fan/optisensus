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

## 待验

浏览器按 MP-002 短时授权将分片传给中台，中台组装后写入回环模拟桶。真实腾讯云桶和凭据待提供。真实桶地域与最小权限、跨域、三台浏览器原生直传、真实撤权、回退及对象和分片的清理回查仍阻断签收。
