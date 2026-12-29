# 内测切换与回退命令审阅稿

**停在部署前。** 本页供后续隔离内测变更审阅。这里只执行了静态校验、临时库演练和本机模拟切换。实际切换须另有部署授权，在已批准的内测主机按[第一阶段结论](launch-p0-1229.md)限制开放范围。保留 `18744` 原代理、四件留存样本和 `55735` 用户已有进度。生产、SCRM 和旧订单重投均不在执行范围。模型试验已获本轮授权，切换与探针本身不发模型订单、不写真实 COS。

## 1. 确认版本、主机和恢复点

本轮产品版本为业务 `54e163bb6ad5f8236eb1abb6f12bdf537c73717b`、中台 `897b215ba4ea91d851dab5ce7190209ad52cdd26`。后续文档提交单列。运行以下代码时按注释分主机执行，使用对应的 Bash 会话保留变量。跳过与该主机无关的命令，不要整页粘贴。

按[第一阶段验收记录](../.scratch/delivery/evidence/QA-FINAL.md#p0-preflight-1229)锁定业务和中台完整提交号。下文使用 Linux、Bash、GNU coreutils、jq、PostgreSQL 客户端与 systemd。每段单独审核。`OPT_SRC`、`TC_SRC` 是相互独立的干净构建目录。只在对照契约的构建机同时提供这两个路径。不要在运行中的工作目录构建。`OPT_SHA`、`TC_SHA` 是完整的产品提交号。批准的主机、制品摘要、测试用户、存储前缀、服务配置版本、旧目标与新目标都要记入本次变更记录。

历史路径见 [QA-HOST](../.scratch/delivery/evidence/QA-HOST.md)。在各自主机仅查本机对应的服务。先确认实际账号、工作目录、启动路径、配置来源及是否共享数据卷。服务未通过 `current` 启动、实际路径与约定不同或旧版本未知时，先停止，按现场拓扑修订命令。

```bash
set -euo pipefail
umask 077
OPT_SHA=54e163bb6ad5f8236eb1abb6f12bdf537c73717b
TC_SHA=897b215ba4ea91d851dab5ce7190209ad52cdd26
OPT_ROOT=/data/tc-ai/optisensus-test
TC_ROOT=/data/tc-ai/platform-api
# 业务机
readlink -e "$OPT_ROOT/current"
systemctl show optisensus-test-api optisensus-test-web -p ActiveState -p WorkingDirectory -p User
df -h "$OPT_ROOT"
# 中台机
readlink -e "$TC_ROOT/current"
systemctl show tc-platform-api tc-platform-media-worker -p ActiveState -p WorkingDirectory -p User
df -h "$TC_ROOT"
```

分别记录旧链接实际指向 `OPT_PREV`、`TC_PREV`，旧探针版本 `OPT_PREV_ID`、`TC_PREV_ID` 与 `TC_PREV_SHA`。先确认业务目录层级是 `releases/<版本>` 还是其 `workspace` 子目录。不要从目录名推测运行提交。备份库、候选库、旧库及配置分开，空间应容纳全部备份、还原副本、两套产物和媒体缓存。

## 2. 隔离构建与验包

分别在对应干净工作树执行，使用仓内锁定工具链和已核准依赖缓存。主机匹配的运行依赖、Python Worker、FFmpeg、字体与隔离渲染镜像需齐备。业务网关使用已核对的契约。发布目录不混入 `references/`、`.scratch/`、开发缓存、个人文件、凭据和本地数据库。

```bash
set -euo pipefail
cd "${OPT_SRC:?}"
test "$(git rev-parse HEAD)" = "${OPT_SHA:?}"
test -z "$(git status --porcelain)"
export NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1
OPT_ID="p0-${OPT_SHA:0:12}"
pnpm run doctor
pnpm run contract:compare "${TC_SRC:?}/platform"
pnpm run release:build "$OPT_ID"
SNAP=".cache/releases/optisensus/$OPT_ID"
jq -e --arg h "$OPT_SHA" --arg id "$OPT_ID" \
  '.head==$h and .releaseId==$id and .dirty==false and (.artifacts|sort)==["api","database","web"]' "$SNAP/manifest.json"
test -f "$SNAP/api/main.js"
test -f "$SNAP/web/BUILD_ID"
test -f "$SNAP/database/src/index.mjs"
for component in api web database; do
  jq -e --arg id "$OPT_ID" '.releaseId==$id' "$SNAP/$component/release.json"
done
```

`release:build` 在本地生成快照并还原原工作目录。将快照的 `database/`、`api/`、`web/` 内容分别装入**全新候选工作区**的 `infrastructure/database/dist/`、`apps/api/dist/`、`apps/web/.next/`。装包时排除 `web/cache/` 和 `web/diagnostics/`，保留原始快照。携带匹配的运行文件、静态资源和迁移工具。核对三个 `release.json` 的 `releaseId`，对最终制品重新生成文件清单和摘要。`release:activate` 和 `release:rollback` 操作本地工作区，不能替代下面的服务器切换。

```bash
set -euo pipefail
cd "${TC_SRC:?}"
test "$(git rev-parse HEAD)" = "${TC_SHA:?}"
test -z "$(git status --porcelain)"
unset PLATFORM_COMMIT PLATFORM_RELEASE_ID
pnpm run platform:check
pnpm --filter @tongchong/platform-api run build
pnpm --filter @tongchong/platform-media-worker run build
for f in platform/api/dist/release.json platform/workers/media/dist/release.json; do
  jq -e --arg h "$TC_SHA" '.commit==$h and .dirty==false and (.releaseId|length)>0' "$f"
done
TC_ID=$(jq -er .releaseId platform/api/dist/release.json)
test "$(jq -er .releaseId platform/workers/media/dist/release.json)" = "$TC_ID"
```

分别按批准的制品清单核签及复算摘要。候选目录与原目录同级，保持原拓扑。中台制品包含匹配的独立数据库包、API 与媒体 Worker。不得覆盖 `/data/tc-ai/runtime`。部署前在新目录核对 `OPTISENSUS_RENDER_SANDBOX_DRIVER=docker`、固定镜像及非特权隔离，不在服务器启用 `local` 回退。

## 3. 停写、备份和恢复验证

先在网关暂停新提交，等上传确认、渲染、派单、回执和补偿任务完全排空。记录在途数、账本余额、对象持有、现有代理留存和权限清单。确认无人写后按业务 Web、业务 API、中台 API、中台 Worker 顺序停服。不同主机分别执行对应命令，禁止借停服务中断任务。

```bash
set -euo pipefail
systemctl stop optisensus-test-web
systemctl stop optisensus-test-api
# 中台机
systemctl stop tc-platform-api
systemctl stop tc-platform-media-worker
```

原库保留，升级只在恢复出的隔离候选库进行。通过受控的 `PGSERVICEFILE` 和凭据文件选择数据库。`SOURCE_PROFILE`、`CANDIDATE_PROFILE` 是服务别名，先核准各自主机、端口、库名、角色和环境标识。清单明确同一物理库时，auth 与 business 只做一次一致性转储。若分库，则在同一停写窗口逐库操作。中台始终独库。运行时配置、密钥引用、数据库级权限、专属数据卷及私有对象清单另做一致快照，保存恢复点。不得在命令行或日志展示连接串、会话和口令。

```bash
set -euo pipefail
umask 077
: "${BACKUP_DIR:?}" "${SOURCE_PROFILE:?}" "${CANDIDATE_PROFILE:?}" "${DATASET:?}"
[[ "$DATASET" =~ ^(opt|auth|business|platform)$ ]]
test "$SOURCE_PROFILE" != "$CANDIDATE_PROFILE"
[[ "$SOURCE_PROFILE" =~ ^[a-zA-Z0-9_.-]+$ && "$CANDIDATE_PROFILE" =~ ^[a-zA-Z0-9_.-]+$ ]]
src="service=$SOURCE_PROFILE"
dst="service=$CANDIDATE_PROFILE"
cd "$BACKUP_DIR"
test ! -e "$DATASET.dump"
test ! -e "$DATASET.sha256"
test ! -e "$DATASET.list"
psql -X -v ON_ERROR_STOP=1 "$src" -c 'SELECT current_database(), current_user, inet_server_addr(), inet_server_port()'
psql -X -v ON_ERROR_STOP=1 "$dst" -c 'SELECT current_database(), current_user, inet_server_addr(), inet_server_port()'
test "$(psql -XAt -v ON_ERROR_STOP=1 "$dst" -c "SELECT count(*) FROM pg_namespace WHERE nspname NOT LIKE 'pg_%' AND nspname NOT IN ('public','information_schema')")" = 0
test "$(psql -XAt -v ON_ERROR_STOP=1 "$dst" -c "SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace")" = 0
pg_dump -Fc --dbname="$src" --file="$DATASET.dump"
sha256sum "$DATASET.dump" > "$DATASET.sha256"
sha256sum -c "$DATASET.sha256"
pg_restore --list "$DATASET.dump" > "$DATASET.list"
pg_restore --exit-on-error --single-transaction --dbname="$dst" "$DATASET.dump"
```

目标必须是专门新建的空库，预置同名且最小授权的角色，独立核对数据库级 CONNECT、CREATE、TEMP。不要使用 `--clean`、忽略对象所有者或跳过 ACL。核对每张表行数、行摘要、所属角色、各运行角色实际权限、序列、对象引用和迁移历史。库内对象、存储、配置或账本有差异就停下，保留旧库。上面的空库检查不能替代对主机和环境的人工核验。

## 4. 核准中间版本，再迁移候选库

对照实库各 schema 的 `_prisma_migrations`、迁移文件摘要和完成时间，拒绝失败记录、同名改写、未知分叉。历史演练从业务 `b6b0b6e5` 和中台 `254c672c5bb1` 出发，分别增加 37 和 11 份 SQL。现场版本以当次只读核验为准。候选库及其配置应完全隔离。现场起点不同须重算差集。

- 旧 `business.depth_artifacts` 如有原始二进制，先停在只扩充对象元数据的迁移 `20261231110000_depth_artifacts_platform_metadata`，由已审核的分阶段迁移流程处理。核对内测私有存储、授权、原件摘要和持有后，按专门批准的导出步骤完成转存。使用 `pnpm --filter @optisensus/api run depth:legacy-export --check` 复查元数据和未处理数，要求 `readyForDrop=true`。未转存前不得应用 `20261231120000_depth_artifacts_drop_data`。缺少这一中间制品或转存许可时保持阻断，不直接跑整库升级。
- 存在旧空间但尚未采用逐台角色的库，先用已复核的过渡版在隔离副本上预览，逐个空间确认，空空间也要确认。测试使用的过渡版为 `8d27345639215a0138d5685c3369ed488d0c8946`，仅适用于确认迁移历史兼容的起点。过渡 API 的 `GET /v1/workspaces/{workspaceId}/roles/preview` 与同前缀 `POST /activate` 由授权管理员使用预览修订号操作。核对授权名单、开通归属、空授权和邀请作废记录。出现 409 必须重新预览。禁止用批量 SQL 代替确认，见 [SH-ROLES](../.scratch/delivery/evidence/SH-ROLES.md)。过渡版不对用户提供服务。
- 最终迁移 `20270101030000_four_role_scoped_only` 会删除旧角色列及邀请表。未确认空间、空授权值或错空间开通均阻断。已经是新制的库跳过过渡阶段。不得降级迁移历史或跳过保护。

下列命令使用配置管理器仅为本次进程注入的**候选库**环境变量，中台与业务分开执行。`TC_CHECK_PROFILE`、`OPT_CHECK_PROFILE` 与相应迁移目标必须一致。阶段 4 只在以上前置确认后执行。

```bash
set -euo pipefail
cd "${TC_SRC:?}"
: "${PLATFORM_MIGRATION_DATABASE_URL:?}" "${PLATFORM_RUNTIME_ROLE:?}" "${TC_CHECK_PROFILE:?}"
pnpm --filter @tongchong/platform-db run build
pnpm --filter @tongchong/platform-db run migrate
psql -X -v ON_ERROR_STOP=1 -d "service=$TC_CHECK_PROFILE" \
  -f platform/database/prisma/migrations/20261228010000_usage_cny/check-cny.sql
```

```bash
set -euo pipefail
cd "${OPT_SRC:?}"
: "${OPTISENSUS_AUTH_MIGRATION_URL:?}" "${OPTISENSUS_BUSINESS_MIGRATION_URL:?}" "${OPT_CHECK_PROFILE:?}"
pnpm --filter @optisensus/database run migrate
psql -X -v ON_ERROR_STOP=1 -d "service=$OPT_CHECK_PROFILE" \
  -f infrastructure/database/prisma/business/migrations/20270101010000_cny_amounts/cny-check.sql
```

两项金额检查可能以 `23514` 拒绝币种未确认的历史数据。此时停止，旧值按原单位保留，逐单查账。不要补零、把积分换成人民币或批量猜币种。两项检查均通过也不能代替逐单账单与模型验收。核对迁移结果、账户余额、持有及项目读回，确认重复迁移无变化。原始资料迁入与部署分开授权，切换时不重新导入演示数据。

## 5. 原子切换与只读检查

本轮本机测试档案不自动发布。沿用已审的准确 HTTPS 来源、公网地址固定和 TLS 校验。MediaKit 实际上传成功使用 `tob-upload-y-d.volcvod.com`，轮换来源 `tob-upload-x-d.volcvod.com` 只核过来源和连接，尚无成功上传记录。不要使用通配域或把回包里的新域自动加入。百炼图片使用新档案成功，旧单沿用原档案。未复核档案、未知旧单和未经证明的端到端路径保持关闭。即梦网页积分单独计量，未知实扣和退款不填写零。

以下命令假设每个版本目录由受控机制绑定对应只读配置引用，切换链接同时选中对应库、存储前缀和凭据版本。若配置由 systemd 外部环境文件或独立配置中心管理，应在停服期间先按已审核的独立流程切换并核对，回退时同步恢复。无法核对时不得启动。链接操作单机原子，跨机仅靠停写和顺序保证一致。

在两台内测机分别加载以下函数。变量 `TC_NEXT` 和 `OPT_NEXT` 为实际目标的绝对路径，`TC_URL`、`OPT_API_URL`、`OPT_WEB_URL` 为各机对应的已核准内网地址，无尾斜杠、凭据和查询参数。`TC_ID` 与 `OPT_ID` 取已验制品记录。每次仅允许已记录的旧路径，切换后核对实际路径和服务进程工作目录。

```bash
set -euo pipefail
switch_test_release() {
  local base="$1" expected="$2" target="$3" staging
  [[ "$base" == /data/tc-ai/optisensus-test || "$base" == /data/tc-ai/platform-api ]]
  test -L "$base/current"
  test "$(readlink -e "$base/current")" = "$expected"
  test -d "$target"
  [[ "$expected" == "$base"/releases/* ]]
  test "$(readlink -e "$target")" = "$target"
  [[ "$target" == "$base"/releases/* && "$target" != "$expected" ]]
  staging=$(mktemp -d "$base/.switch.XXXXXXXX")
  ln -s "$target" "$staging/current"
  mv -Tf "$staging/current" "$base/current"
  rmdir "$staging"
  test "$(readlink -e "$base/current")" = "$target"
}
check_test_platform() {
  local trace
  trace=$(cat /proc/sys/kernel/random/uuid)
  curl -fsS --max-time 10 "$TC_URL/health" | jq -e '.status=="ok"'
  curl -fsS --max-time 10 "$TC_URL/version" |
    jq -e --arg sha "$1" --arg id "$2" \
    '.service=="platform-api" and .commit==$sha and .releaseId==$id and .dirty==false'
  curl -fsS --max-time 10 -H "X-Trace-Id: $trace" "$TC_URL/ready" |
    jq -e --arg t "$trace" '.status=="ready" and .workerReady==true and .traceId==$t'
}
check_test_business() {
  curl -fsS --max-time 10 "$OPT_API_URL/health" |
    jq -e --arg id "$1" '.service=="optisensus-api" and .status=="ok" and .release==$id'
  curl -fsS --max-time 10 "$OPT_API_URL/ready" |
    jq -e '.status=="ready" and .workerReady==true'
  curl -fsS --max-time 10 "$OPT_WEB_URL/api/health" |
    jq -e --arg id "$1" '.service=="optisensus-web" and .status=="ok" and .release==$id'
}
```

先中台，复查 Worker 进程的工作目录和制品版本。就绪失败时保持业务关闭。下列启动命令执行后，等待各服务完成启动才做探针检查。

```bash
set -euo pipefail
switch_test_release "$TC_ROOT" "$TC_PREV" "$TC_NEXT"
systemctl start tc-platform-media-worker
systemctl start tc-platform-api
systemctl is-active --quiet tc-platform-media-worker
systemctl is-active --quiet tc-platform-api
check_test_platform "$TC_SHA" "$TC_ID"
```

中台通过后才启动业务。确认数据库及存储指向新副本、四角色拒绝路径和三台已有项目可打开。只用已授权的合成资料做只读核验。旧任务继续按原键查回，缺账进入待核。实际服务和 COS 联调按第二阶段单列取证。

```bash
set -euo pipefail
switch_test_release "$OPT_ROOT" "$OPT_PREV" "$OPT_NEXT"
systemctl start optisensus-test-api
systemctl start optisensus-test-web
systemctl is-active --quiet optisensus-test-api
systemctl is-active --quiet optisensus-test-web
check_test_business "$OPT_ID"
```

## 6. 异常回退

仅适用于**仍停写、原库和原文件完整、未产生新业务写入或外部副作用**的窗口。先阻断新请求并核对后台任务、原始持有和账本。发现新写入、派单、扣费、对象变化或未知状态，保留两边快照，先逐单对账和迁回增量。未核清前禁止直接切回。步骤 3 至 4 失败且链接未动时，无需切链接，复核原配置与原库后按中台、业务顺序重启旧服务。

```bash
set -euo pipefail
# 仅停止本次已启动的单元，先业务、再中台
systemctl stop optisensus-test-web
systemctl stop optisensus-test-api
# 中台机
systemctl stop tc-platform-api
systemctl stop tc-platform-media-worker
# 中台机，仅在当前指向 TC_NEXT 时切回
switch_test_release "$TC_ROOT" "$TC_NEXT" "$TC_PREV"
# 已同步恢复中台旧配置、旧数据库和旧对象前缀后才启动
systemctl start tc-platform-media-worker
systemctl start tc-platform-api
check_test_platform "$TC_PREV_SHA" "$TC_PREV_ID"
# 业务机，仅在当前指向 OPT_NEXT 时切回
switch_test_release "$OPT_ROOT" "$OPT_NEXT" "$OPT_PREV"
# 已同步恢复业务旧配置、原库和原文件后才启动
systemctl start optisensus-test-api
systemctl start optisensus-test-web
check_test_business "$OPT_PREV_ID"
```

若仅一方切换，只回退已换的一方。原库损坏时按步骤 3 将备份恢复到另一组新空库，核对数据库、对象快照、任务和权限后再绑定旧服务。不得将备份直接覆盖到任一现用库。维持停写，直到双仓探针、授权用户读取、跨账号拒绝、四件代理样本和关键数量核对通过。保留失败制品、日志、备份摘要和切换前后版本记录。
