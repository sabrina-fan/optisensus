# QA-FINAL 交付预审 · 2026-12-26 19:07 PST 中间快照

[2026 年 12 月 30 日增量验收索引](QA-INCREMENTS.md)单列本地组合结果。全系统发布签收仍以工单全部前置为准。

最新记录见[12 月 30 日部署前候选核验](#p0-candidate-1230)，第一阶段记录见[12 月 29 日部署前核验](#p0-preflight-1229)。下文保留历史结论。

**阻断，当前不签收，维持 ready-for-human。** [工单](../issues/QA-FINAL.md)的 15 项直接前置中 10 项标记 done、5 项进行中。两仓均在 feature/sunwentong，均有未提交修改及新增文件。以下 HEAD 只能定位基线。

| 仓库 | HEAD | 尚未锁定的范围举例 |
| --- | --- | --- |
| Optisensus | `b6b26f3aebd22fd8dbfcc1af18d8d51fb1b14055` | 任务提交、取消、查单、IC/JM、MP-003 v3.1、测试与证据 |
| tc-agent-runtime | `b1dc0579cd4d68cb12eea756567163c2d623f570` | 执行仓储、模型、COS、媒体 Worker、SDK、MP-003 v3.1 |

本次用 pstack 的 principle-prove-it-works 核查 Git、票据、报告及本地链接，运行 `python3 -B docs/check_tickets.py` 和 `python3 -B docs/check.py`。两项退出 0，145 项归属唯一、106 张执行票、18 批、78 个编号、192 个待办，文档勾选功能 7/66、后端 0/12。其余测试数字均引用历史报告或并行工作树记录。本次未执行产品验收、外联、付费或锁版复跑。

## 范围与依赖

[票据](../issues/)共 114 张，100 done 均有同名报告、5 in-progress、1 ready-for-human、8 wontfix。上次预审曾报 QA-IC 前置 IC-013 未完成，本次 [IC-013](IC-013.md) 已回到 done。按[覆盖表](../coverage.md)逐行追踪编号、实现票与汇总票，另按[待办](../../../docs/to-do-list.md)逐条回填必交行为、证据位置和决定。报告存在、票据归属和文档勾选均只作索引。

| 汇总票 | 编号范围 | 本轮纳入 | 票面状态 |
| --- | --- | ---: | --- |
| QA-IC | IC-001～017 | 17 | done |
| QA-CY | CY-001～016 | 16 | done |
| QA-JM | JM-001～016 | 16 | in-progress |
| QA-SHARED | SH-001～007、PL-001～006 | 13 | in-progress |
| QA-RUNTIME | MP-001～012 | 12 | in-progress |

共 74 项待逐项严格复跑。CY-017～020（独立自动剪辑、即梦数字人、短剧工作室、对标查找）暂缓。OPT-SAVE、OPT-SEND、OPT-VIEW、OPT-WATCH 四票另计。CY-011 三个外部来源、跨台汇总与传递、关页目录监控和静默写盘按现有决定排除。归属检查待确认 0 项，业务仍待确认模型等价差异、许可与费用、IC-013 同轨重复时间窗处置。范围变更先补票再重算。

### 进行中的五项直接前置

| 证据 | 工单依赖 | 已有记录 | 签收缺口 |
| --- | --- | --- | --- |
| [ENG-COS](ENG-COS.md) | BASE-005、ENG-ENV | 32f89000 与中台 f7a4459d、eb83efc2、3ac58508 等回环，分片经中台组装 | 授权测试桶、地域、CAM 最小权限、CORS，三台原生直传与断点续传、撤权、前缀对象及分片清零、回退 |
| [QA-AI](QA-AI.md) | ENG-ENV、MP-005-I/S、MP-006-R | [逐字审计](QA-AI/prompt-parity-audit-20261227.md) 22 组固定片段；[业务回环](QA-AI/business-loopback-20261227.md)早期 56/59，后续 JM-004 业务 60/60、中台 88/88 | 三台逐流程完整消息、工具、参数和媒体顺序，CLI 内部消息、热词权重、标点与置信度、OCR 空结果和实时终稿差异逐项批准。逐条不同接口路径同版授权冒烟、回执和计量，复核[用量缺陷](QA-AI-DEFECT-2.md) |
| [QA-JM](QA-JM.md) | ENG-ENV、JM-011/015/016 | JM-010/011 冲突回执首轮 3/5，回环复测 5/5，原单恢复只结算一次 | 核准档案后实测参考视频、音色、口播与带看、尾帧续段、重做、取回下载、丢回执查单、取消和单次结算 |
| [QA-RUNTIME](QA-RUNTIME.md) | ENG-ENV；[签收另需九票](../issues/QA-RUNTIME.md) CY-006/012、IC-013/014/016、JM-010、MP-005-C/I、MP-006-R | a6b264aa + b1dc0579 的 R3 洁净 Linux 离线 92、HTTP 28，R4 见下 | 关闭迟到受理，重验 MP-001～012、真实身份与权限、远端队列、深度、VAD、语音、追踪计量、逐引擎及样片 |
| [QA-SHARED](QA-SHARED.md) | ENG-OFF、QA-APP、QA-CY、QA-IC；[签收另需 QA-JM](../issues/QA-SHARED.md) | 34049981 双端无独显矩阵、预览和原片保护 | 等 QA-JM 真实条件闭环，同版 macOS/Windows 复跑关页、续跑、权限与恢复 |

### 其余十项直接前置均标记 done

| 证据 | 已交付边界与锁版复核 |
| --- | --- |
| [ENG-RIGHTS](ENG-RIGHTS.md) | 登记七类许可。Hypit、Popost、Remotion Player、自动渲染、字体、即梦正式接口、真人资料逐项补适用版本、用途、具名责任人、成本及书面放行。 |
| [QA-IC](QA-IC.md)、[QA-CY](QA-CY.md) | 复验 IC 授权与 WebM 存储、Hypit 默认注册及超时恢复，CY 图书、时间线、审批、批量交付与仅 CY 授权。QA-FRAME 重开时联动两票。 |
| [QA-APP](QA-APP.md)、[QA-SEC](QA-SEC.md) | 跨仓模拟和隔离回归。复测 QA-RUNTIME 核心、越权、重放、撤权、日志脱敏及真实测试环境隔离。 |
| [QA-HOST](QA-HOST.md)、[QA-FRAME](QA-FRAME.md) | b6b0b6e5 + 254c672c 私网回退。取帧 41 点含 2 点未提交、1 点不可判定，远端用模拟 COS。复核 IC-015、CY-007、JM-012 请求、回读、保存及异常。 |
| [QA-LOAD](QA-LOAD.md)、[QA-RECOVERY](QA-RECOVERY.md) | 采用 LOAD 12 月 26 日登记目标和复测段，历史首败保留。本机模拟 22 项场景、62 项判定，恢复演练 196 项。复跑 30 条批渲染、P95、CAS、资源峰值、队列与清理。 |
| [UI-001](UI-001.md) | 首版 6fcb2200 加工作树，双端各 50 场景。补同版浅深主题、权限导航、通用状态、键盘焦点和可访问名称。三台各交真实代表页基线、实图、差异与判定，历史样本见 [IC](qa-ic/08-live-canvas-import.png)、[CY](qa-cy/talk-04-export-ready.png)、[JM](QA-JM/04-narration-segment2-480p.png)。 |

间接证据索引：[ENG-ENV](ENG-ENV.md) 复核独立测试环境及路由，[ENG-CACHE](ENG-CACHE.md) 复核缓存保护与回收，[ENG-OFF](ENG-OFF.md) 复核离线草稿和补登，[ENG-EVAL](ENG-EVAL.md) 复核评测隔离和历史超时。[ENG-SANDBOX](ENG-SANDBOX.md) 为补充报告，复核目标 Linux 架构、容器隔离和挂载，单独记录 x86_64 覆盖。

## 锁版前未闭环

1. **P1 迟到受理**。[R4 18:50 PST](QA-RUNTIME-R4.md) 在超时到期或断连后先查到 204，远端随后受理成功，业务已失败或取消、释放预算，重启仍无执行号。中台独立 HTTP + PostgreSQL 也观察到 204 后 202。须复跑报告探针的期限内外、断连、对账和取消分支，核对原单可追踪、终态一致、预算只结算或释放一次。并发明确取消已在该快照复验，双实例 8/12 路与迟到回包仍列回归。
2. **严格门禁与仓级失败**。R4 记录 MP-004 11 例中 7 项差异，含权威未受理允许补交。IC-013 独测 9 项、JM-004 13 项 matched，原版回放均为 0。并行报告另见 frame-jobs-recovery-http 取消字段 TS2339、MP-003/JM-008 未用导出、格式和架构可维护性失败。各轮源码不同，逐条留首败和同版复测。本次盘点时本地缺 `.cache/migration/results.json`。
3. **真实接口与外部条件**。[历史冒烟](QA-AI/real-spotcheck-20261225.json)、[语音矩阵](QA-AI/speech-matrix-20261225.json)、[TTS 复验](QA-AI/tts-recheck-20261225.json)按各自版本归档。Seedance 在 1cb06e44 返回 403，15b296d7 的 [HappyWan](QA-AI/happywan-smoke-20261226.json) 仅一次带水印纯文本成功，实扣未知。待负责人明确必测档案、预算、水印和许可，提供专用测试身份、桶、受控接口及授权样片。逐路径记录用途、档案版本、请求摘要、实际费用与回执，禁止重复付费重投。

## 最终锁版复跑清单（待执行）

按[架构第 13、14、18 章](../../../docs/Optisensus.md)与[验收约定](../guide.md)在隔离测试环境使用两仓同一对干净提交。以下从 Optisensus 根目录运行，假定中台为同级目录。先核对两仓锁文件、Node 和 pnpm、测试数据库、容器、浏览器及合成夹具。给每条命令设置限时，分别记录运行编号、版本、起止时间、退出码和日志。任一失败或版本漂移均阻断，修复后重新锁版。

### 版本、构建与契约

```sh
git rev-parse HEAD
git status --porcelain=v1 -uall
git -C ../tc-agent-runtime rev-parse HEAD
git -C ../tc-agent-runtime status --porcelain=v1 -uall
node --version
pnpm --version
python3 -B docs/check_tickets.py
python3 -B docs/check.py
pnpm run doctor
pnpm --dir ../tc-agent-runtime run platform:verify
pnpm check
pnpm build:business
pnpm test
pnpm affected --plan
pnpm affected
pnpm architecture --fitness
pnpm formal
pnpm test:containers
pnpm contract:compare ../tc-agent-runtime/platform
pnpm verify
```

比较 SDK 与契约版本及摘要，尤其 MP-003 0.3.1。R3 六组与 IC-013 工作树七组分开存档。记录 affected 实际基线及覆盖，宽松总检后仍逐项执行严格检查。

### 迁移与回放

按[迁移规则](../../../tools/migration/README.md)在独占的干净测试副本串行运行。以下脚本按当前范围核对编号，逐项限时 30 分钟，首个失败停止，复跑时使用新目录。每次检查会刷新公共报告，核对日志是否已进入本轮报告生成步骤，排除旧缓存。逐编号核对样例数、原版回放数、新版入口和副作用、差异批准及缺样例，未执行项保持待验。

```sh
python3 -B - <<'PY'
import os
import signal
import subprocess
import tempfile
from shutil import copy2
from pathlib import Path
import re

coverage = Path(".scratch/delivery/coverage.md").read_text()
ids = re.findall(r"^\| ([A-Z]{2}-\d{3}) \|", coverage, re.M)
counts = {"IC": 17, "CY": 20, "JM": 16, "SH": 7, "PL": 6, "MP": 12}
expected = {f"{group}-{i:03}" for group, count in counts.items() for i in range(1, count + 1)}
if len(ids) != 78 or set(ids) != expected:
    raise SystemExit("覆盖表变化，重核范围")
out = Path(tempfile.mkdtemp(prefix="qa-final-"))
print(out, flush=True)
reports = Path(".cache/migration")
for item in ids:
    if item in {"CY-017", "CY-018", "CY-019", "CY-020"}:
        continue
    dest = out / item
    dest.mkdir()
    previous = {p: p.stat().st_mtime_ns for p in reports.glob("*")}
    with (dest / "run.log").open("wb") as log:
        proc = subprocess.Popen(["pnpm", "migration:gate", item], stdout=log,
                                stderr=subprocess.STDOUT, start_new_session=True)
        try:
            code = proc.wait(timeout=1800)
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait()
            code = 124
    (dest / "exit-code").write_text(str(code))
    for name in ("results.json", "index.html", "report.png", "player.png"):
        path = reports / name
        if path.is_file() and path.stat().st_mtime_ns != previous.get(path):
            copy2(path, dest)
    if code or not (dest / "results.json").is_file():
        raise SystemExit(f"{item} 阻断，检查 {dest}")
PY
```

### 跨仓、业务与恢复

```sh
pnpm --filter @optisensus/api test:qa
node --test --test-concurrency=1 --test-timeout=180000 apps/api/test/tasks-policy-http.test.mts apps/api/test/worker-tasks.test.mts apps/api/test/worker-recovery.test.mts apps/api/test/mp003-*.test.mts
pnpm --dir ../tc-agent-runtime/platform/api exec vitest run --maxWorkers=1 src/execution.test.ts src/execution-recovery.test.ts src/execution-inline-usage.test.ts src/usage.test.ts src/contract-version-compatibility.test.ts src/execution-media.e2e.test.ts
pnpm --filter @optisensus/web exec playwright test -c playwright.config.mts ui-001.spec.mts ui-001-visual.spec.mts ic-013-hypit.spec.mts
pnpm --filter @optisensus/api test:qa-load
node tools/dev/recovery/drill.mts --stage full --runtime-root ../tc-agent-runtime
```

- 补跑 [R3 洁净 Linux 探针](qa-runtime/r3/clean-linux-probe.sh)及离线与 HTTP 套件、R4 并发和迟到受理探针、各 QA 报告的业务入口与跨机矩阵。探针按实际请求、事件和账本判定。双端视觉使用既有基线，浏览器自动化拦截外联。
- 授权后按测试环境逐项复核外部条件。记录 testRunId、traceId、jobId、executionId、usageId、版本、产物摘要、耗时和费用。清点测试库、队列、控制键、临时文件、对象和分片，保留清理查询与零残留证据。
- 回退演练记录兼容快照、触发原因、切换前后健康与权限检查。越权、重复计费或影响既有服务时停止新流量，恢复兼容版本，保留原单查单和历史资产，核对单一投递方、在途结清及账本后再下线旧版。结束时复核两仓 HEAD 和工作树。

## 最终评审

[AGY 增量复审](ARCH-REVIEW-AGY-FINAL-20261226.md) 的 5/5 关闭仅对应 83615034 + b1dc0579。功能与 QA 收口、本地提交及同版复跑后，按工单由 sunwentong MacBook 的 agy（Gemini Helium XHigh、完全访问、禁用 Plan）终审分层边界、中台统一能力、模型语音、存储媒体、调度计量、安全隔离、契约及代码与文档工单一致性。记录送审双 SHA、范围、结论、采纳项修复、新版复测与复审。任一必交证据、许可、实测、回退或阻断项未闭环，整版继续阻断。发布另行申请。

## 2026-12-28 UTC 整合复核

本节续记前面的历史快照。当前仍阻断。主树新增 3b3ab7b5 已并入业务整合分支。执行票 123 张，另有 8 项暂不纳入。逐项覆盖与前置以当前[执行票](../issues/QA-FINAL.md)为准。

### 三台操作复核

原型按 598d2f2a。业务 aa003e84 集成以下改动。在同批工作树用正式页面、合成账户、临时库和平台替身执行三个工作台的定向场景 7/7，再执行 `qa-business-visual.spec.mts`，三宽双主题 18/18。复跑时使用隔离工作树，在 apps/web 运行 `pnpm exec playwright test -c playwright.config.mts qa-business-visual.spec.mts --workers=1 --global-timeout=261000 --update-snapshots=none`。以下图片保留采样时状态，不覆盖原基线。

| 工作台 | 首次失败和修复 | 实测与剩余边界 |
|---|---|---|
| IC | 水合时丢失新建点击、在途刷新覆盖创建、节点按下即捕获导致双击失效，见 4592f28b 和 cc3ee3b6。cb12b21f 修复导演台加载前后焦点环和撤销提示。db6081bd 修复草稿阻止撤权和初始节点授权错位。 | [窄屏归档](qa-final-1228/ic-dark-narrow.png)显示一个画布、六节点、两连线。核对创建、重开、双击、撤权和回执前刷新。助手仅一次请求。外部 MCP、真实模型和提示词等价性未签。 |
| CY | 原工程缺独立 JSON 和高清规格，390 宽历史标题换行。fbc18708、ea0e9bfb、a723b0a4、bcd9bb7e 分别处理主题、修订回访和高清交付。 | [导出记录](qa-final-1228/export-spec.png)可下载竖片两档，实测 30 fps、60 帧、2 秒、AAC 48 kHz 双声道。字幕与原素材 ZIP 保留，JSON 只含修订和引用。图书在同项目入口另看出片历史，授权与剪辑归档分开。 |
| JM | 旧测试等待已更名标题，845f7bec 按口播文案定位。待核时页面吞掉原单报价，d8a287ce 保留同版报价，撤权和错版隐藏。 | [平板保存回访](qa-final-1228/jm-light-tablet.png)是四角色和人民币切换前的旧页面，不能作新角色或 JM-CNY 的证据。手动和后台查原单均未重复派发。 |

IC-011 另在临时库以正式 API 和 Worker 复测。换素材 ID 或写入人伪重放从 200 改为 412，47a6d792 保留原件删除后原请求重放。迟到持有、阻塞行锁时丢租和释放失败按 67db8f25、7e49b7b6 复测，17/17。重跑 `node --test --test-timeout=240000 apps/api/test/personal-assets-http.test.mts`。确认画布与回执不被改写，待补偿可恢复，原请求重试不重复持有。

### 签收边界

- 金额切换见 [MP-CNY](MP-CNY.md)，计算值和供应商实扣见 [MP-COST](MP-COST.md)。合成回环未产生实际扣款。
- 角色迁移与工作台授权按 SH-ROLES 验收。QA-UX 由用户启动的既有 Claude Code 会话独立审查。下游复验须使用角色改造后版本。
- 待核原件许可、真实服务与存储条件、提示词差异、逐项视觉与操作签收，不能据离线样例判定完成。锁版后再按工单要求安排架构终审。

### 四角色回访及双仓隔离（2026-12-28 UTC）

[SH-ROLES 专项](SH-ROLES.md)已通过。三台分别使用仅开通本台的普通成员登录、编辑、重新登录并下载，复核六份下载与两个视频完整解码。共享审批降权后的[只读状态和零次后继执行](QA-SHARED.md#逐台授权与审批降权2026-12-28-utc)已复验。旧空空间话术与当前平台授权方式不一致，详见 [QA-UX 未决差异](QA-UX.md)。此处保留 UI-001 视觉失败，未更新历史基线。

两仓业务 `73df22a6` 与中台 `e818e38d` 采用正式 API、Worker 和临时数据，供应商与对象存储按本机合成环境验证。执行 `pnpm test:integration run --target local-synthetic`，显式指定两个工作树、独立运行编号、工作目录与证据目录。前一轮业务 `567243a7` 的 cny-1228-a06 为 55.115 秒。本轮 [cny-1228-a07 脱敏清单](qa-final-1228/integration-a07.json)为 52.789 秒，双批相互隔离，8 项误指全部按预期拒绝。两批服务无强制终止，二次清理均确认已清空，执行、存储行、文件、Redis 键和平台记录残留均为零。

验收参照 `598d2f2a:docs/prototypes/redesign`，目录对象为 `8d1578d4b2e1a62790550f98c9d9962d9053f64f`。工作树含后续原型脚本和测试改动，复核确认稿须按提交号读取。以上为整合阶段的本机复验。完整四角色 QA-UX、同版真实外部验收、逐项差异批准及锁版终审仍待完成。

### 业务 e62e258c 与中台 2a2aa682 复验（2026-12-28 UTC）

- [cny-1228-a08 脱敏清单](qa-final-1228/integration-a08.json)记录两仓完整提交与原报告摘要。合成联调 43.607 秒，八个误指按预期拒绝，双批隔离，十个服务正常停止，二次清理确认已清空，对照数据保留。十份契约逐字节一致。API 的 `test:qa` 通过 56 项，真实 COS 和百炼两项跳过。中台全套及[取消时序与存储保留问题](QA-RUNTIME.md#16-媒体取消与缓存2026-12-28-utc)单列。
- 业务先执行 `pnpm run doctor`，再执行 `pnpm test`、`pnpm formal`、`pnpm test:containers`、`pnpm architecture --fitness`，全部通过。Vitest 主套件 356 项，数据库越权 30 次均拒绝，架构测试 37 项，可维护性新增债务为零。重复片段 2252 对，本次未取得可比新增重复率。
- 受影响检查首败为 IC-010 测试夹具多余导出。删除未使用的转导出，保留行为断言。双仓 IC-010 回归 4/4，失败记录 `a0576551da57495285ca9e615bf0b0ef` 复跑通过，复跑号 `31fdb20dc1944ded869cc1ffcee97228`。独立 `pnpm affected` 全量通过，记录 `44eff0b5f96945b8be3336739140fd00`。
- [逐号严格门禁](qa-final-1228/strict-1ca0b78e.json)在业务 `1ca0b78e` 逐一执行 `pnpm migration:gate 编号`，纳入的 74 项通过，登记样例 653 条，其中原版回放 16 条。暂缓的 CY-017～020 不计入。随后在 `e62e258c` [复测六项](qa-final-1228/strict-e62e258c.json)，IC-010、CY-011、JM-004、JM-010、PL-001 和 PL-005 通过。两个批次的编号统计不可相加，仍需锁版复测。

### 三台资料与权限（2026-12-28 UTC）

业务 `e62e258c`。合成包在隔离测试空间内执行预检、发布、检索、应用、重开与撤回。普通成员只在授权工作台可读，个人副本隔离，目录分页不显示正文。启动失败后回收本批资源。以下仅覆盖合成资料，未发布原包、未解锁许可暂缓项。

- API 使用 Node 单工执行 ic-data-access、cy-data、bundle-http、cy-bundle-freeze，12/12 通过。Python 的 tools/bundle_scan 和 tools/bundle_release 为 57 项及 65 个子例通过。
- apps/web 目录使用 Playwright 单工，禁止更新基线。ic-data、ic-data-catalog、cy-data、jm-data 共 7/7。bundle-admin、bundle-publish、ui-bundle-role 共 19/19，含管理页模拟错误、真实业务 HTTP、子进程隔离及启动失败回收，未将所有用例计作双仓实联。
- 实测截图见[画布资料目录](qa-final-1228/ic-catalog.png)、[工程卡片快照](qa-final-1228/cy-hub.png)与[即梦服装副本](qa-final-1228/jm-wardrobe.png)。

### 双仓主树复验（2026-12-28 UTC）

业务 `b124abae`，中台 `2a2aa682`。本次复核使用临时库、合成账号和本机模拟供应商。真实服务、未获批的素材、权限改造后的独立体验复审及 AGY 终审仍待完成。

- 主树执行 `pnpm test:integration run --target local-synthetic`，指定两仓根目录及独立工作、证据目录。[cny-1228-a09 脱敏记录](qa-final-1228/integration-a09.json)含提交、原报告摘要与回收数量。41.571 秒，双批重复准备计数不变，同应用同键复用，跨应用独立，两向越权读取均为 403。8 个误指按预期拒绝，浏览器无外部请求被拦截。10 个服务正常停止，两批二次清理均已空，控制样本保留。
- `pnpm contract:compare` 十份一致。独立树首次按默认相邻路径找不到中台，指定同版 platform 目录后通过，双仓主树按默认目录复跑通过。中台检查可从业务仓运行 `pnpm --dir ../tc-agent-runtime platform:check`、SDK 27/27、API 的 usage、models-s、execution-media.e2e 三组 41/41，API 与媒体 Worker 均构建通过。
- 业务 `pnpm check`、类型检查、`pnpm test`、`pnpm formal`、`pnpm architecture --fitness` 均通过。架构 37 项，新增债务 0，重复片段 2254 对，新增重复率不可比。主树 `pnpm verify full` 记录 `7f986cb6004149cd8507a6a11d0bf1c0`，74/78 匹配，CY-017～020 待定，16 条原版样例回放。另附早一版 `e62e258c` 的[逐号严格验收](qa-final-1228/strict-all-e62e258c.json)，74 项共 653 条样例。此项须在最终锁版后重跑。
- Playwright 单工复测 4/4。普通成员直达资料发布页返回工作空间，不请求管理批次。同账号跨三台授权及会话降级通过。工作流在缺预算账户、无定价、余额不足时均未派单，管理员经 API 配置后，同一运行完成预览、审批与样片，见[缺账户](qa-final-1228/workflow-missing.png)与[恢复后](qa-final-1228/workflow-completed.png)。另验[画布助手自动回退](QA-AI.md#ic-010-显式自动回退)。工作流使用合成媒体回执，未验证管理网页开户。
- 主树设置 `OPTISENSUS_RUNTIME_ROOT` 为中台主树绝对路径，执行 `pnpm --filter @optisensus/api test:qa`，73 项通过，0 项失败。真实 COS 和百炼文本调用两项跳过。取消后可补登记的正式结果仍按 MP-002 保留，见[授权复用反例](QA-RUNTIME.md#20-取消与补登记共用写入授权2026-12-28-utc)。

### 9d424897 回归与真实环境复查（2026-12-28 UTC）

业务 `9d424897` 和本机中台 `2a2aa682` 的十份契约一致。已部署中台为 `14e58961`，缺少本地后续加入的 MP-CNY 和 MP-COST 契约。以下分别列出本机复测、经已部署服务的真实调用与历史回读。保留未决项，未签收整票。

#### 本地合成验收

- CY-011 首次缺少选题范围，刷新后重试还会换请求号。现可选择[本书已存轮次](qa-final-1228/cy-ideas-scope.png)，同标签页内刷新后重试原请求，选稿重开仍显示[本轮引用](qa-final-1228/cy-ideas-draft.png)。正式页面验证跨轮隔离、跨书 422 和只读 403。使用临时库的合成历史记录，不含第三方采集。
- JM-006、JM-012 首次缺少当前首段入口，版本参数返回 400。现可从复核片段绑定当前首段并取尾帧，见[浅色](qa-final-1228/jm-bind-light.png)与[深色](qa-final-1228/jm-bind-dark.png)。上传会话过期仍可操作。相同摘要换版后拒绝旧版本，连点复用，切换任务后不跟随迟到响应，第二段重做预览恢复且无新增模型调用。
- MP-006-R 由业务测试客户端直连本机中台 HTTP 和 WebSocket，语音上游为本机替身。初次漏签 platform.probe 导致 401，补齐后验证跨主体 403、断线重连、重复片去重、取消和撤权。终稿缺起点时保留 0–200 ms 未确认区间。业务客户端读回唯一回执，46 tokens，费用未知。业务网页未接入实时麦克风。
- 三台普通成员分别登录、重登和下载，3/3 通过。核对 10 次权限，20 次跨台读项目均为 403。IC 画布 ZIP 的内嵌图与下载逐字节一致，回导成功。CY 图书成片 252 帧、JM 口播 96 帧完整解码。三个成功场景均已回收临时库。此处使用平台替身，覆盖当前逐台授权版本，后续删除旧角色的改动需重新验证。
- `30d2ddec` 的 IC-DATA / CY-DATA 合成包验证通过，Python 32 项、API 12 项、浏览器 7 项。四角色 HTTP 探针 129 个检查点通过，撤权后旧直链及 Range 均 403，撤回后旧资源 404，本人副本可读。未发布原包，人体模型仍待许可核对。[CY 的 11 个声音已按决定排除](CY-DATA.md#cy-omit-11)，共享候选 1,468 项不变。

#### 验证命令和范围

设置 `OPTISENSUS_RUNTIME_ROOT` 指向已构建的本机中台，使用临时 PostgreSQL 与 Redis。在业务仓根先运行 `pnpm build:business`。首次登记检查缺实时转写与首段取帧两个文件，补入 API 和 Web 的 test:qa 后通过。

```sh
pnpm test:registry
node --test --test-concurrency=1 --test-timeout=160000 apps/api/test/qa-ai-wire-realtime.test.mts apps/api/test/qa-realtime-pair.test.mts apps/web/test/qa-jm-tail-current.test.mts
pnpm --dir apps/web exec playwright test -c playwright.config.mts test/cy-011-research.spec.mts --workers=1 --global-timeout=200000 --update-snapshots=none --trace=off --output=../../.cache/cy-pair-run
node --test --test-concurrency=1 --test-timeout=160000 apps/api/test/{qa-booktext-references,qa-booktext-ideas,book-studio-reference-http,book-studio-domain,qa-frame-pair,qa-jm-frame-bind}.test.mts apps/web/test/jm-011-remake-model.test.mts
```

上述三组依次为 9/9、1/1、34/34。检查、类型、架构、形式化和 `pnpm test` 通过，架构新增债务 0。`pnpm verify full` 运行号 `7d70030b541549d4bc01f0a82bb0e2ce`，`pnpm affected` 触发全量 `0aff3459fbe2487282a9397d0c33dbee`，均通过。分别运行 `pnpm migration:gate` 检查 CY-011、JM-006、JM-012 和 MP-006 通过。总表 74/78，CY-017～020 暂缓。16 条原版回放为总数，未把四次运行累加。锁版后仍需全编号复核。

#### 真实调用与历史复查

见[脱敏回执和下载核对](qa-final-1228/cloud-9d424897.json)。本轮业务 `30d2ddec` 的本机中台直连百炼测试在发往供应商前返回 OUTBOUND_URL_BLOCKED。保留拒绝记录，未调整网络策略。业务正式 HTTP 另接已部署中台，先查档案，未声明 max_tokens，选用已发布的无参数 qwen-plus v1。独立合成账号仅提交一次，HTTP 202，返回 OK。原键和原单两次回读一致，非成员 403。唯一成功回执输入 12、输出 1。临时预算保留 128 tokens 待核，结算 0。实扣金额未知。

在 `9d424897` 通过已登记主体复查历史 Chat、OCR、文件转写、语音合成和实时转写，五笔均通过当前业务用量解析器和原单身份校验。另对四笔历史合成媒体单按原编号和命名空间只读核对归属，再用原主体访问部署端。初次查单使用 model.read 返回 403，按客户端契约改为 model.execute 查原单、model.read 查用量，两组各 4/4。九笔各有一条成功回执，供应商费用均未知，未重发。

- 原主体重新获取短时预览授权，两条分离音轨、HappyWan 参考视频和深度视频均可下载，字节数和 SHA-256 与历史记录一致。首次探针误将签发路径当作下载路径，修为正式授权路径并保留同源限制。HappyWan 为 49 帧、2.041667 秒，回执 2 秒，有水印。另查 Seedance 旧拒绝单，调用内无用量数据，统一用量仍有一条失败回执，实扣未知。未重试该单。
- 深度视频走不可寻址管道遇到 partial file。相同摘要的文件按可寻址方式完整解码 HEVC 10-bit 90 帧。业务 `30d2ddec` 回放跟踪 89/89 帧对，46 个关键帧，零回退。[实物核对](qa-final-1228/depth-export.png)从上到下为原片、深度和导出。固定版保留关键帧但使用计数为零，跟随版仅计实际使用的两镜。未核供应商保留及删除条件。
- MP-VAD 另取既有同源 6 秒粉噪合成样片，在 `30d2ddec` 本地复验。分离双轨零样本延迟，兼容混音相对干声能量停顿少恢复 279 ms。两句原声同相分量在分离混音中分别再降低 26.56 和 26.40 dB，重叠背景相对自身停顿基准仍损失约 3.15 dB。未改默认混音，未验多人叠声和完整听感。
- 本机模拟 COS 11/11。真实 COS 的桶地域查询为 200，版本、CORS、ACL 和两个浏览器来源的预检均为 403。正式测试在存储启动时返回 storage_config_invalid，未进入三台上传。本轮新增、删除的真实 COS 对象均为 0，旧保留对象未动。已部署中台的文件下载不会证明真实 COS 直传通过。

#### 主树和交付复验

- 业务主树快进至 `9d424897` 后重建并运行 `pnpm --filter @optisensus/api test:qa`。81 项中通过 79 项，失败 0 项。默认跳过真实 COS 和百炼 2 项，两项实测的实际入口和失败原因分别见上节。本机中台同一提交 `2a2aa682` 的 `pnpm --dir ../tc-agent-runtime platform:verify` 通过，SDK 27、数据库 74、API 1056、媒体 Worker 162、独立运行检查 11。
- CY-016 从正式编辑器回访修订 0，导出横竖 720p 和 1080p。四片均为 30 fps、60 帧、音画各 2 秒，字幕及工程包核对通过。发现单独的编辑缺口。确认稿 `598d2f2a` 的 `cy.js` 第 606–629 行要求「基于此版编辑」复制所选版。此时选择 0 后另存 2 仍继承 1 的替换和字幕。保留该版本首败，下载旧版不能作为编辑副本通过的证据。

### CY-016 旧修订另存与整合复验

上节首败由 `d7c4e47b` 修复。按确认稿 `598d2f2a` 的 `cy.js` 第 606–629 行，回看修订 0 时可显式选择「基于此版编辑」。在修订 1 有未保存输入时，放弃副本或另存 2 均可返回原草稿。回读三份工程 JSON，2 只有副本字幕，未带入 1 的替换和第二条字幕。双窗口冲突 409 保留输入，只读账号无写入口，直写 403。草稿只在当前页面保留，刷新会重置。实测 [390 像素回看](qa-final-1228/cy-revision-review.png) 和 [编辑副本](qa-final-1228/cy-revision-copy.png)。

整合 `216fbee6`，本机正式 Web、API、临时 PostgreSQL、合成媒体和模拟平台。执行 `pnpm build:business` 后，`pnpm --dir apps/web exec playwright test -c playwright.config.mts test/editor-copy.spec.mts test/ui-005-editor-export.spec.mts --workers=1 --global-timeout=230000 --update-snapshots=none --trace=off --output=../../.cache/cy-copy` 通过 6/6。两份竖屏成片完整解码，720×1280 和 1080×1920 均为 H.264 60 帧、2 秒，AAC 48 kHz 双声道、2 秒。类型、检查、架构 37 项、单测 356 项及 `pnpm migration:gate CY-016` 均通过。补验收地图后 `4cf4c9d1` 全量验证 `02fd356216774cca9863adfcaee21845`、受影响范围全量验证 `b9c2113cdb3749e28198590cbe158d8c` 通过。74/78，CY-017～020 暂缓。

另核对业务 `d7a37e0a` 与中台 `2a2aa682`，`pnpm test:containers` 与 `pnpm test:integration run --target local-synthetic` 通过。批次 `cny-1228-a10` 的两组测试空间、库、队列和对象隔离，8 个误指场景全部拒绝。再次清理均报告已清理，执行、记录、存储行、文件、Redis 键均无残留，对照数据完整。此项只覆盖本机合成环境。

## 19df4ec6 工作流开户、分单位合计与回归

版本　业务 `19df4ec6` 已快进到本地 `feature/sunwentong`，中台 `2a2aa682`。本机合成环境，未推送或更新部署。

- 工作台管理员从[成员管理](qa-final-1228/workflow-budget-ic.png)为本台运行成员开户并逐任务定价，运行人回原工作流恢复。旧 PUT 并发写两次均返回 200，首次增加 `createOnly` 时两次 400。`2b46675e` 与 `f6965b89` 让新开户只接受一次，冲突返回 409 且原额不变。旧调额入口仍有效。IC、CY、JM 正式页面与授权、迟到隔离在 `100f948c` 复验 6/6。
- `b2202109`、`4abc7e3c` 修复混合单位和超安全整数导致的拒读。JM 两账户合计 9007199254.740992 元，原先 422，复测 200。旧 totals 保留安全字段，超界字段为 null。新版按账户单位与币种展示，未知币种不推断。整合后 JM-003 在 `b1113db5090e4880ad6043f2ce9ebf80` 揭示旧单一单位响应新增字段。`19df4ec6` 保留单组安全合计原结构，仅混合或超界时提供精确分组。旧客户端若只接受数字，超界时需升级。
- JM-007 和 IC-010 已保留[首败及复验](QA-PARITY.md#首败复验)。中台本机与独立 Linux 测试详见 [QA-RUNTIME 第 23 节](QA-RUNTIME.md#23-同机隔离联验与逐引擎复验)。

复跑　`pnpm build:business`，业务仓设置本地中台根路径后执行 `pnpm --filter @optisensus/api test:qa`。定向 `node --test --test-concurrency=2 --test-timeout=180000 apps/api/test/{jm-009-budget-http,tasks-usage-ledger-http}.test.mts`。工作流页面使用 `pnpm --dir apps/web exec playwright test -c playwright.config.mts test/sh-workflow-budget.spec.mts --workers=1 --global-timeout=191000 --update-snapshots=none --trace=off --output=../../.cache/sun-budget`。

结果　合并后主树构建通过。预算接口 16/16，双仓 QA 81 通过、0 失败，真实 COS 与模型两项默认跳过，未重投。全量 `pnpm verify full` 通过，记录 `0a5f4af6efbb40598e895f890e0c9699`。单测 356/356，架构新增债务 0。受影响范围 `pnpm affected` 选择全量，记录 `d148ada3094347b19a16a16da262fb19`。迁移全量回放原版 16 条，新版匹配 74/78，CY-017～020 暂缓。另在主树按编号分别执行 `pnpm migration:gate`，[六项严格检查](qa-final-1228/strict-19df4ec6.json)均通过，共 40 条登记样例，这六项自身的原版回放数均为 0。未据此签收原版逐项等价、QA-UX 或全系统交付。

## 2026-12-28 分项复核

[样例和界面](QA-PARITY.md#图书选题与授权展示复验)与[独立中台联调](QA-SHARED.md#独立中台联调)分开记账。`ea8bd5c1` 修复模型明确拒绝后预留未释放，五类合成拒绝占用从 700 回到 700，无新增受理。断流和未知结果仍待核。全量复跑发现 JM-010 迁移入口无法载入 HTTP 参数属性，`e68a6710` 分离错误类型后该编号门禁与 26 项单测通过。未代签锁版、真实对账或终审。

## 2026-12-28 合入后核对至 2ae0aa2d

[49 项动作索引](QA-PARITY.md)、[六入口与公共 SSE](QA-AI.md)、[对标时长](QA-JM.md)、[双人混音](MP-VAD.md)已归档。业务 `2ae0aa2d` 类型、测试登记、架构 37 项、双仓契约 10 项、快速检查 `37a45ed61a5f4b9eaffcdbc2ffae7116` 通过。中台 `f330ec60`。本次尚未锁版。UI-001 正式 18/20，旧视觉基线保留。模型差异、真实跨段、许可及 COS 物理清理等按分票保留。

业务 `142d7853` 的 affected 自动触发全量验证 `bda6a8b7452f4b9daa75554bf772c1a5`。检查[旧版探针调用点](../../../tools/migration/contracts.mts#L129)发现通过子进程执行了三处原版函数共 16 个样例，违反只读约定。核查 references 跟踪、未跟踪和忽略项均未见改动。后续隔离复核只读已冻结样例并执行新版目标，74 个编号 653 项匹配，未据此签严格迁移或最终门禁。

## 2026-12-28 验收范围更新

按用户决定，[COS 测试数据留存](ENG-COS.md#测试数据留存决定)，不增删权限，不要求测试对象或分片清零。此前关于测试数据物理清理的阻断撤销。其余隔离、授权与产品回收要求不变。AI 以[原版调用对照](QA-AI.md#原版优先与语音复核)为准，未经验证的差异保留。

<a id="close-1228"></a>

## 2026-12-28 · c80d5e44 证据复核

版本　业务 c80d5e44，核对中台 94b76532 的对话契约记录。

复跑　运行 `python3 docs/check_tickets.py` 和 `python3 docs/check.py`，逐票复查原始报告，整合后另验同版两仓。

结果　仅盘点交付状态。IC-010、CY-005 的已验检查点保留，整票列入签收前置。群众大阵列拖动、VAD 短音效、视频接线、COS 和各专项未完。原版样例或文档检查通过不等于签收。未发布、未执行真实联调。

原始记录　[人工清单](../human-acceptance.md)、[后端差异](QA-PARITY.md)、[用户路径](QA-UX.md)、[跨台](QA-SHARED.md)。

本轮基线固定为 c80d5e44。仅对照本地 Git 历史、原始执行日志和脱敏输出，复跑栏列出复验入口。本次只运行工单生成、文档检查与差异校验，未重跑产品。后续主线的 IC-010、CY-005、报价契约变更已列在对应证据尾部，不计入本批签收。

<a id="final-lock-20261228"></a>

## 2026-12-28 · 最终锁版模型范围预审

**业务 `f6f32cbb` × 中台 `c337e501`。** JM 尾帧夹具首败已关闭。新版行为及双仓离线回归通过。[后端一致性矩阵](QA-PARITY.md#parity-lock-20261228)仍为 47/49 可签，IC-014、IC-015 共用的 MP-VAD 短音效质量尚未达标。QA-FINAL 保持 `ready-for-human`，13 项总验收均未代签。本节按下列原始记录预审，保留上节历史版本判定。

### 业务门禁与首败

首轮 `525def23` 的 `test:qa` 退出 1，85 通过、2 失败、2 跳过。JM 子例及父例同因失败，预算请求发出前，预置身份夹具误读动态建台的开通号。修复源 `c594213d` 与合入版 `f6f32cbb` 同父同树，补丁一致，仅改 5 个测试文件（+15/-9），未改产品代码。预算和定价改用本批预置开通号，Web 撤权使用本批测试上下文。[单文件与整组复验](QA-RUNTIME.md#frame-lock-20261228)均通过。

下表逐项对应 t18q 锁版目录的 `status`，`$G` 指该目录。除取帧单文件在 `apps/api` 执行外，业务命令从仓根执行。

| 命令 | 退出码 | 实测范围与结果 |
| --- | ---: | --- |
| `pnpm run doctor` | 0 | 开发环境检查通过 |
| `pnpm --silent verify list --json` | 0 | 读取验证入口与副作用 |
| `pnpm --silent verify drift --json` | 7 | `baseline=null`，无可用基线，未修改基线 |
| `pnpm --silent verify quick --dry-run --json` | 0 | 预演快速检查 |
| `pnpm contract:compare /Users/tongchong/Desktop/tc-agent-runtime/platform` | 0 | 10/10 份契约版本与摘要一致 |
| `pnpm check` | 0 | JS/TS 5,196 个文件、Python 38 个文件 |
| `pnpm typecheck` | 0 | 类型检查通过 |
| `pnpm build:business` | 0 | 数据库、API、Web 构建通过 |
| `pnpm test:containers` | 0 | 三模块读写、30 次越权拒绝、事务与 Redis 入队出队通过 |
| `pnpm architecture --fitness` | 0 | 37/37，新增债务 0，新增重复率不可比 |
| `pnpm test` | 0 | Vitest 49 文件 372/372，pytest 82 项及 65 个子测试，登记与媒体各 3 项，Turbo 两项缓存命中 |
| `pnpm formal` | 0 | Vitest 7 项、Python 1 项，66 份输入摘要不变 |
| `pnpm verify quick --json` | 0 | 仅执行 check，首次通过，`trackedDirty=false` |
| `pnpm test:behavior` | 0 | 74 个编号、110 个文件，753/753，零跳过 |
| `python3 $G/reconcile.py` | 0 | 逐例与官方文件、编号及计数一致 |
| `node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=240000 test/qa-frame-pair.test.mts` | 0 | IC、CY、JM 及父例 4/4 |
| `pnpm --filter @optisensus/api test:qa` | 0 | 21 文件 89 条，87 通过、0 失败、0 取消，真实 COS 和真实模型各跳过 1 条 |
| `python3 $G/resources.py` | 0 | 本轮临时资源残留 0 |

形式化验证中，TLC 覆盖 96 个状态、230 步，8 项规则成立。Lean 证明闭合，Z3 前三项为 `sat / unsat / sat`。负控复现重复发送和授权后撤权仍签发的反例。结论限于模型。

业务侧通过 `NODE_OPTIONS` 加载 `pg.mjs` 和 `qa-pg.mjs`，使用本机回环随机端口、SCRAM 隔离的 PostgreSQL 16.9。行为 41、容器检查 1、取帧 1、双仓 QA 19，共 62 个实例逐一匹配启停。14 个 Compose 项目的容器、网络、卷和本轮临时目录、进程均零残留，缓存路径已恢复。此批未覆盖业务 PG 17 容器。

### 中台独立门禁

中台 `c337e501` 独立门禁当时只读对照业务 `525def23`，业务 doctor 与契约比对均退出 0。合入夹具后的双仓对照见上表。以下命令中 `$P` 指中台独立工作树根目录。`pnpm --dir "$P" run platform:check` 退出 0。首次 `pnpm --dir "$P" run platform:verify` 退出 1，自设 `TMPDIR` 指向证据目录时，`changed-types.test.mjs:39` 的合成风险测试遇到 Oxlint 子进程失败。最小复现 `repro-long` 退出 1，恢复系统临时目录后 `repro-default` 退出 0。普通文件两种路径均通过。未分辨路径长度与目录嵌套的影响，按临时环境夹具问题关闭，未记产品缺陷。

保留两个 Vitest worker、全部测试、断言和构建脚本，完整 `platform:verify` 复验退出 0，耗时 224.04 秒。SDK 33、DB 74、API 1,085、媒体 Worker 162，共 **1,354/1,354**。四包构建通过。脚本 29/29，独立进程、边界、配置失败、恢复、令牌及合成回退演练 11/11，分列计数。数据库验证空库、重复迁移、摘要、权限隔离及重建保护，25 个迁移文件顺序一致。

中台使用官方 `postgres:17-alpine` 缓存镜像，容器内实测 PostgreSQL 17.12。按随机名称核对 DB 1、迁移 1、API 85，共 87 个容器，残留 0。未操作预存的 4 个其他容器。

### 交付范围与待决事项

- [排期](../ticket-plan.md)共 140 张执行票，137 张 `done`，MP-VAD 和 QA-PARITY 两张 `in-progress`，QA-FINAL 一张 `ready-for-human`。另列 8 张 `wontfix`。[覆盖表](../coverage.md)的 78 个编号中，CY-017～020 暂缓并保持隐藏。其余 74 个与本轮 `official/all.json` 编号集合完全一致。本轮未执行完整 verify、原版回放或逐号严格迁移复验，历史记录按原版本保留。
- 历史后端矩阵 IC 15/17、CY 16/16、JM 16/16。唯一技术阻断为 [MP-VAD](MP-VAD.md) 可选分离的语音内短音效损失，目标约 0.8，成片仅 0.12646/0.12932。默认保留 `compatible`。上游须改善同源回轨，或取得授权独立无对白底轨，再由模型侧复验事件增益和原声泄漏。人工听评不能替代技术复验。
- `525def23` 审计截止快照覆盖双仓 848 条本地分支（业务 740、中台 108）及 22 棵工作树（业务 18、中台 4）。未发现明确遗漏的应合产品补丁。18 棵业务树均有私有材料，工作树、未保存文件和独有证据均保留。弱引用保护范围包括 stash、仅 reflog 可达的提交和无当前引用的对象。本轮未删除或强清。快照时在途的夹具改动按上文最终提交核销。
- **AGY 架构与底层终审待执行。** 按[总验收要求](../issues/QA-FINAL.md)在功能和 QA 收口后核对双仓同版，保留发现、整改及复审证据。终审完成后，本节只需追加文档结论及证据索引。既有[人工验收清单](../human-acceptance.md)按各自授权和签字条件执行，本轮未实调外部服务、付费、签收或发布。

### 原始记录

业务侧路径相对本机独立树父目录 `/Users/tongchong/Desktop/.optisensus-worktrees/20261227-real/`，各目录均有 `report.md`。

- `mp-vad-decision-1228/.cache/final-gate-f6f32cbb-1228/` 保存 `base`、`runtime-version`、`patch-check.txt`、`status`、各命令日志、`official/all.json`、`ids.tsv`、`files.tsv`、`cases.tsv`、`resources.log` 与 `projects.txt`。首轮见同树 `.cache/final-gate-1228/`。
- `qa-ai-final-1228/.cache/qa-frame-fixture-1228/` 保存修复前后 API、Web、回归及清理记录。
- `ic-dir-crowd-perf-1228/.cache/final-delivery-audit-1228/` 保存逐票、编号和分支核对表。`cy005-close-1228/.cache/final-worktree-dedup-1228/` 保存业务工作树与保护清单。
- 中台独立树 `/Users/tongchong/Desktop/.tc-agent-runtime-worktrees/mp-video-price-ui-1228/.cache/final-platform-gate-1228/` 保存 `report.md`、`status.tsv`、`verify.log`、`verify-repeat.log`、`image.log`、`pg-version.log` 与 `end`。

<a id="final-lock-bb1a2da0"></a>

## 2026-12-28 · 最终锁版、AGY 终审与双仓门禁

**最终锁版：业务 `bb1a2da0d6f2f0019d92db10f83909f2a6b3a514` × 中台 `bd1ab027f7f1efc9a83bde8be86d2da4a755efef`。**

AGY 沿用既有只读线程 `sunwentong-macbook/t1m` 完成最终增量复审，结论为 **交付代码与架构终审通过，未发现新增 P0/P1**。首轮 0 P0、4 P1、7 P2 中，P1-1 停机排空由中台 `c6df3d62` 关闭，P1-2 原版回放自动执行由业务 `d2deb08e` 与文档 `bb1a2da0` 关闭，P1-3 经正式权限测试确认为协作核账边界且非阻断，P1-4 反代模板与文档由中台 `15d4e689`、`bd1ab027` 及业务 `bb1a2da0` 关闭，P2-2 语音取消竞态由中台 `86976717` 关闭。其余 P2 可延后，不扩大为新阻断。完整整改、包摘要与源码行号证据见[AGY 最终架构审查与双仓锁版门禁](ARCH-REVIEW-AGY-FINAL-20261228.md)。

业务 `bb1a2da0` 的最终门禁全部通过：文档与工单检查、10/10 跨仓契约、`pnpm check`、类型、业务构建、Vitest 49 文件 372 项加 pytest 82 项与 65 子测试、形式化、37/37 架构检查且新增债务 0、`pnpm verify quick` 运行号 `ecf2eac997a74ab49098cc4c8468dfe0`、PostgreSQL 16.9 容器权限、74 个行为编号 753/753、迁移默认核验 71 `matched`/3 `blocked`/4 `pending` 且原版回放 0 次、21 个正式 QA 文件退出 0。`pnpm migration:gate JM-005` 未获单项授权时按预期退出 1。资源审计确认 61 个隔离 PostgreSQL 实例成对停止，13 个 Compose 项目零残留。

中台 `bd1ab027` 的 `platform:check` 与完整 `platform:verify` 全部通过。SDK 33、数据库 74、API 1,093、媒体 Worker 162，合计 1,362/1,362，运行演练 11/11，两包构建通过，数据库为 PostgreSQL 17.12。87 个随机临时容器全部回收，既存 4 个 `tc-platform-*` 容器前后一致，网络与卷零残留。

工单现状保持 140 张执行票中 137 张 `done`、2 张 `in-progress`、1 张 `ready-for-human`，另有 8 张 `wontfix`。[MP-VAD](MP-VAD.md) 的可选分离短音效技术指标仍阻断，默认保持 `compatible`。[QA-PARITY](QA-PARITY.md) 随该技术阻断保持 `in-progress`。QA-FINAL 保持 `ready-for-human`，全部人工实机、真实外部环境、许可与签字事项统一保留在[人工验收清单](../human-acceptance.md)的 21 张主责票、48 项中。

本轮未推送、未部署、未创建 PR，未执行真实外联、付费、生产迁移或原版回放。未运行会触发原版回放的完整 `pnpm verify`。历史分支、工作树与私有证据全部保留，未执行清理。最终门禁与本机审查记录位于业务 `.cache/final-gate-bb1a2da0-1228/`、中台 `.cache/final-gate-bd1ab027-1228/` 及业务 `.cache/final-arch-review-1228/`。

## 2026-12-29 · 本轮范围与复验

按[确认范围](../ux-scope-decision.md)，原 MP-VAD 与 QA-PARITY 开发阻断解除，保留历史质量实测。新增 UI-UX-ALL 为签收前置，141 张执行票中 139 张完成，两张进行中。上一版 AGY 结论仅覆盖原锁版，待全站界面整改合入后复验增量。

<a id="candidate-1229"></a>

## 12 月 29 日双仓候选复验

业务 `c2e604a1`，中台 `0332c216`。仅本地提交与离线联验。下表记录每批实测时的版本，待锁版后跨台复核。

| 范围 | 证据与结果 | 仍需核对 |
| --- | --- | --- |
| MP-002 写入授权 | 中台 `7d2e2c26`，业务 `002f038a` 和 `a93ccb0b`。派生取消终局、释放计量、双证一致且无交付后才弃用。签名 HTTP 和临时数据库复验丢回执、重启重放、跨空间拒绝及延迟补登记。10 项契约对照一致 | 实际云对象删除和真实供应商另列，未配置自动扫单 |
| 改片与图书 | `0e5a6249` 将换版、修订、补丁和审批事件放在同一事务。`31a627b8` 仅领取本次失败生成的释放记录。故障注入、重启与并发重试均有覆盖 | 锁版复验暂停、恢复与历史素材 |
| 即梦 | `90987757` 修正换词遗留的旧提示词，`456ff9b8` 阻断缺来源的冲突报价，`903ed13f` 修正同版释放后再次预留。连同上行合入 `070b5bbf`。91 项 API 和 4 项浏览器回归通过 | 旧币种展示及样板合并后再核金额、撤权与原单恢复 |
| 预算待核 | `16a20afd`、`d0a557e7`、`65871a80`、`a04994c8` 等合入 `c2e604a1`。原汇总 484321 字节触发代理 502。保留 262144 字节上限，管理页按 20 条读取。隔离库和正式 Next 实例读到 100、100、1 笔同序待核，能打开最早一笔。汇总 21 页最大 35698 字节，1 账户、201 预留、402 流水无漏重。翻页零写入。旧账维持原单位，人民币独立核实 | 所有支付与供应商流量使用替身，未据此签真实账单 |
| 门禁 | 预算组合 5 个 API 文件 43 项、26 项 Playwright、构建、类型、代码检查、Knip、形式化和架构检查通过。架构新增债务为零。主线程私有目录 `.cache/main-thread-1229/` 内见 `repair070-*.log`、`bpac2-*.log` | 双仓全量门禁与最终架构复审待同一锁版 |
| 数据库 | 本机演示库的私有备份在隔离副本执行两项迁移。业务版本由 89 升至 91，147 张表逐表核对原有字段和行摘要，第二次部署无变化，独立恢复验证通过。见 `schema91-rehearse-c2.log` | 原库未改，副本演练未覆盖生产迁移 |

### 原始导出迁移的验收范围

授权仅涵盖本机已批准的内部导出或脱敏副本，按[验证约定](../../../docs/validation-policy.md)在隔离测试库与私有归档检验。主线程负责临时副本和报告的清理。原件在仓库外只读，授权终止时停止使用并按来源清除副本。外联和付费额度均为零。正式映射限定已授权的目标账号、空间和项目。保留项须能由来源查回原件及原因，历史运行不得自动重投。缺件、未知币种、许可待审及凭据排除分别记账。

| 验收分项 | 当前证据 | 通过条件 |
| --- | --- | --- |
| MIG-001 至 003 | IC 标准包、大包拆分、SQLite 和个人素材已有隔离验证，单件超过 512 KiB 的 4 件及 2 个缺件分别留因 | 核对每个来源的归属、引用、去重、编辑和重开。不得截断超限单件 |
| MIG-004、005 | CY 原导出 ZIP 预检按清单找到 WAV，路径告警脱敏。工程历史以已授权目标保存。音频落库与工程回读使用惰性替身 | 原始音频只读预检与替身联验分列。历史快照不得伪造可执行图书或新任务 |
| MIG-006、007、012 | JM 19 份任务快照、17 个任务与 1 份归档的历史费用按来源单独核对 | 验证历史稿和素材，区分明确零与未知数。归档损坏必须阻断整批验证 |
| MIG-008、013 | 批次、文件校验、重入、回滚及持有保护在集成 | 核验同单恢复、跨账号拒绝、部分失败及改后保留。远端存储按人工清单另列 |
| MIG-009 至 011 | 共享目录、暂不支持的原件、脚本视频、Popost、逐镜复刻和账号归属逐项核对 | 只读清单核来源、许可及摘要。敏感配置不导入，用户身份与工作台授权须显式匹配 |

以上 MIG 编号用于归拢本次迁移验收场景。现有功能迁移门禁按原登记编号和必验样例判定。新编号尚未登记，不能标为严格通过。

<a id="p0-preflight-1229"></a>

## 12 月 29 日部署前核验

**结论为有条件放行隔离内测候选。** 限已授权测试人员、隔离库、独立对象前缀及已验证的模型配置。网页积分单的状态未知，暂缓这一派单入口。新单实扣、退款待核，不能自动结清。不能落实隔离、待核或原库恢复时，不切换。未推送、未部署、未改生产和已有用户数据。

[部署前清单](../../../docs/launch-p0-1229.md)中 01～05 的结果按下文范围生效。[切换与回退手册](../../../docs/launch-p0-commands.md)供后续审阅。服务器实测、真实 COS、手工验收、全站视觉、锁版和 AGY 终审各自保留，QA-FINAL 继续进行。

| 本地分支均为 feature/sunwentong | 已测产品提交 | 本机构建标识 |
| --- | --- | --- |
| Optisensus | `54e163bb6ad5f8236eb1abb6f12bdf537c73717b` | `p0-54e163bb6ad5` |
| tc-agent-runtime | `897b215ba4ea91d851dab5ce7190209ad52cdd26` | `897b215ba4ea` |

主线程 t192 核对两仓本地 P0 分支，提交均已进入相应候选。其他分支的 237、8 笔非祖先提交按补丁、路径及后续替换复核，305 条文件处置中 62 条视觉样板后置。保留未提交的独立树。已收起 14 个交付完毕的终端，保留 17 个可继续交接的会话。

本机证据根目录为主工作树 `.cache/main-thread-1229/`。以下未写路径的日志均在该目录。打开 `p0-evidence/index.html` 可离线检索 49 项能力和 21 笔调用，播放三份下载样片和两段合成原声。表格、截图、原日志索引和摘要随报告在本机保存。仅提交文档，私有原件、凭据、签名地址与测试产物不入库。

### 01、02　从登录到交付

工作台按原版行为表核对 IC 17 项、CY 16 项、JM 16 项。`p0-evidence/workbenches.tsv` 记录原入口、新路径、角色、只读、窄屏、隐藏操作、首轮疑点和补验。分项复用本地正式构建和 Chromium 的隔离测试。原版只查已有依据，未运行原程序。尚未逐一重验的快捷键、右键及非关键细节在各行保留。

| 工作台和交接 | 首败、修复与可复查结果 |
| --- | --- |
| IC · t1bc `5d6db245`、`093ededd`、`65dcac22` | 由首页新建画布，编辑、保存、重开，核对 v3 归档文字、全景、机位、PNG 与 CRC。Hypit 正式项目有入口，另一个实验页只能直达。IC-003 两处测试管理员初始化 401 改用同一隔离 API 的邀请流程，同域 6/6。 |
| IC-002、IC-CLIPBOARD | 同画布整组粘贴、撤销重做、保存重开后有 16 节点、9 连线、3 分组。只复制内部连线，清除原任务引用。跨画布和降权拒绝。隔离库操作前、重开后、拒绝后三次读汇总，账户及总额相同，预留和流水均为 0。一次文档 PUT，模型、媒体两路 POST 均为 0。见 `p0-clipboard-ledger.log`。 |
| IC-005 · t192 `c5cd7032` | 合法的第三机位 1908×802 超出旧像素限制，导出误报 MEDIA_VERSION_NOT_FOUND。仅新增准确尺寸与机位，保留血缘、摘要与解压限制。1280×720、1908×802 均通过写回、重开、导出、回导、再重开。宽图 122122 字节与 ZIP 内相同。见 `p0-ic-cam-red.log`、`p0-ic-cam-rc.log`。 |
| CY · t1b9 `9ed06b51`、`3297d854` | 390 宽登录、建项目、上传 6 页 PDF、改稿重开、一键出片和下载。视频 1080×1920、30 帧/秒、252 帧，核对 SRT 和 ZIP 四件。早期另加外围限制的渲染失败保留在 `p0-rc-cy-diag-1.log`，隔离复跑成功，见 `p0-rc-cy-replay.log` 和 `p0-check-outputs.log`。 |
| CY-016 | 有权用户停留 31 秒后，点旧字幕、工程链接均 403。修后点击分别重读本书一次、取对象一次、落地前核账号一次。版本和摘要一致才下载，连点只落一份。切号、撤权、错版、坏字节拒绝。旧地址仍到期失效。 |
| JM · t1cd `36028c1a`、`f889362d`、`ab5f136a` | 首页口播、带看分别填稿进入制作台，保存、重开、390 宽选段试听、替换、复核与下载，各一次创建、一次模拟提交、一次合成。各 720×1280、96 帧、4 秒。未填稿的空带看仍可能回口播，填稿后模式正确。 |
| JM-010 | 原先缺 480p 的续段仍可提交。现定位不兼容段且不派单，合法首段可单独提交。另一次迟到回读覆盖新词，保存遗漏第二段。暂扣回读复现后，确认第二段手改 20 字从 v20 到 v21 仍保留，替换回执逐字相同，提前整单保存无漏词写入。 |

同一候选的 `p0-combined-web.log`、`p0-core-ic-final.log`、`p0-core-jm-final.log` 分别通过 6、4、5 项。`p0-candidate-files.log` 核对下载文件和请求次数。剪贴板补验单列。CY-008 业务链接回收和恢复后旧链接均为 410，新链接 200、撤权 403。图书已签的对象在本地存储替身上可读至剩余的 30 秒窗口结束，过期后 403。服务器与真实 COS 尚待验证。

### 03　原始导出与恢复

t1c3 在业务 `da938680`、`11c46855`、`423d738a` 分组复验。候选的迁移引擎、CLI 及数据库迁移与末批一致。对照授权来源、隔离副本和私有归档逐项核对，15 组 10 批共 978 件、619111186 字节。179 件做映射，798 件保留原件，1 件重复。业务对象按独立口径共 98 个，重跑新增 0、复用 98。见 `p0-migration-crosscheck.log`、`p0-evidence/migration.tsv` 和合成回归 `mi-p0-suite.log` 68/68。

- IC 标准包 8 份，大包拆 6 份。SQLite 的 WAL 格式曾使个人分支误报归属未核。修后 6 画布中 5 有效、1 空白，有效者 1 份可重开、4 份缺件未激活。另读到 1 条提示词、6 份个人文本，2 个视频缺件。3 个历史工作流只读不执行。9 个个人包共 55 项，新增 19、复用 31、重复 1。4 项超过单件 512 KiB 的原件原样保留。
- JM 原先 17 个任务未出现在授权项目，回滚还清空新设默认库并断开 2 条关联。t1c1 的 `509e850c`、`3a1cb614` 绑定授权项目并保留无法安全删除的库。19 份快照 28 段归并为 17 任务 24 段，3 库、6 素材、4 关联、8 媒体及 14 持有逐项核对。重跑、两次回退后保留默认库、改名及全部关联。20 份历史费用的 90 个字段按来源比对，未带入活动账本。
- t1bf 的 `1cb036c9` 修正脚本项目映射。4 行、12 节点、8 条边及另存的第二版均可读。5 件附件仅归档。Popost、逐镜复刻有 7 个入口无法唯一确定、12 份媒体未匹配，保留原件及原因。
- CY 回读 5 本 27 页，8 工程和 11 个历史任务仅作授权快照，读回 59 件媒体，缺 4 件。另一个导出缺 PDF，保留原包。原音频只在内存预检，业务入库试验使用等长脱敏替身。
- 部分失败时首轮 7 成功、1 失败，恢复仅补 1。损坏后验证退出 1，复原再通过。错账号、错目标、错摘要被拒。按批回滚移除 14、保留 84，剩余持有 142。重复回滚结果相同，跨批复用和用户后改受保护。没有删除远程对象或重导本机已有项目。

### 04　人民币和积分

本轮 20 笔人民币路径与 1 笔网页积分分开记录。主线程按 t1bb 的逐单表及后续原单回执核对调用和用量摘要，见 `p0-evidence/orders.tsv` 与 `p0-orders.log`。本轮自设上限为 190 元及另计 24 积分。**本轮没有可以逐单关联的真实扣款或退款账单。** 所有未知项保持待核，不以余额、估价或计算额填充实扣，不重投原单。

| 证据 | 结果与口径 |
| --- | --- |
| 本轮有两种金额的 7 笔 | 估价共 4.660000 元，按测试费率计算共 4.472670 元，相差 0.187330 元。未覆盖其余调用。 |
| 历史 RunningHub 两笔 | 每笔 67652 token，按每百万 52.5 元计算为 3.551730 元。记录每笔 3.552 元，差 0.000270 元。历史记录合计 7.104 元，未计入新单。见 `historical-bills.tsv`。 |
| 隔离账单与双仓签名 HTTP | 5 万 token 计算 3.25 元，模拟实扣 3.10 元。重复和并发实扣只记一次，迟到实扣、累计退款、异单冲突和旧价拒绝复验通过。旧价返回 409 PRICE_CHANGED，无派单。`p0-join-cny.log` 4/4。 |
| Seedance 业务入口 | t1cd `22e4a212` 保留旧混帧组合的 422 负测，合法五素材参考单独验证。查回同键、取消、冲突、丢回执不重复提交。核价与合成计量分开，预检通过不代签自适应比例实片。 |

对账时先核原账户、供应商单号、账单行号与币种，再核实扣、退款和净额。凭据不足继续待核。旧币种保留原单位。余额 40 积分前后相同无法证明已结清或免费。

### 05　模型回执及实片

21 笔中 15 笔成功，2 笔只按原号独立取回，3 笔失败，1 笔待确认。按回执计数，独立取回的结果不计入网关成功数。测试均使用授权测试凭据和合成输入。以下数据无生产或真人素材。

- t1bg 使用火山第二把测试密钥。Seedance 2.5 返回 38830 个总 token，估价 2.80 元，计算 2.718100 元。HappyWan 视频估价和测试计算额各 1 元，缺实测用量。两份原片静音、均可解码。火山实时识别在第 6 包后中断，从第 7 包恢复，22 个确认无重复，缺起始毫秒字段。
- t1bc 的 MediaKit 七笔中 VAD、双域分离与深度成功。VAD 与分离各 3000 audio_ms，分离双轨只计一次。深度 90 帧，有残影，缺时长计量。旧分离原号完成，独立取回两轨，网关仍为 pending。三笔失败均无供应商号，未重试。双上传来源的新场景均实际走 y，x 仅验证精确来源和 TLS，未实传。不能反推旧单失败原因。
- 百炼十笔中九笔成功。首笔语音 15 字输入计 28，网关原单回读曾为 502。t1bj 的中台 `897b215b` 从公开回执中排除合成素材，独立新场景 16 字计 30，按原号、原键与业务入口读取均 200。两次转写分别 88、90 token，OCR 505，画布对话 11103。两步工具请求分别 11139、11228，仅一次读节点，撤权 403，无新增预留。
- 百炼旧方图已由供应商完成，仅按原单独立取回 1024×1024，网关仍为 running。t192 的 `5c221cdc` 按档案核图像能力，另一个横图场景 1280×720 正常登记，预览、恢复同版。未修改在途档案。
- 即梦网页原号只在 Hub 排队，未获上游号，未找到唯一匹配的历史记录。保留 unknown 和 cost_pending，见 `p0-jm-recover2.log`。不重新发送，不凭余额归因。

**成品实测**　`p0-recheck-media.log` 与 `p0-evidence/downloads.tsv` 记录下载结果、解码和声音对照。JM 使用实际取得的静物视频在正式页换片，生成占位和识别复核使用本机替身。两片保留标识，配百炼合成语音，480×854。口播用 Seedance 97 帧，约 4.042 秒。带看用 HappyWan 49 帧，末帧补 47 帧至 4 秒，后半段静止。两片音轨与原声相关系数约 0.999755。未验真人口型及网页直出。

CY 纯书页为第 4 页，短稿混合模式单镜按末镜规则显示封面。实际下载为 1080×1920、30 帧/秒、88 帧。ZIP 内 2.928 秒原声逐字节相同，解码比对相关系数约 0.99998，字幕与第 4、33、88 帧相符。字幕测时用本地回执，未再发模型请求。

### 双仓复验与切换限制

| 检查和日志 | 结果 |
| --- | --- |
| `p0-verify-full.log` | 业务 `pnpm verify full` 首次通过，记录 `cc86795795274c1abadca6242f130ab3`。376 个 Vitest、84 个 Python 测试及 65 个子测试、4 个对照页测试。迁移匹配 71/78，IC-006、CY-011、JM-005 受原版禁运行限制，CY-017～020 待定。MIG 编号未单独登记为严格门禁。 |
| `p0-runtime-final.log` | 中台 `platform:verify` 通过。SDK 33、数据库 74、API 1151、Worker 162，独立进程、鉴权及切换回退 11 项。 |
| `p0-final-static.log`、`p0-behavior-combined.log` | 10 项契约一致。构建、类型、格式、Knip、形式化和架构检查通过，架构 37 项新增债务 0，新增重复率 0.71%。新版 74 编号共 779/779，其中三台 601 项覆盖 49 个编号。 |
| `p0-db-guards.log`、`p0-cy-016-gate.log`、`p0-db-risk-final.log` | 30 次越权拒绝，队列进出通过。CY-016 登记样例、43 项风险规则及 63 项数据库测试通过。 |
| `p0-pairs-final.log`、`p0-pairs-repro.log`、`p0-pairs-clean.log` | 初次外层限制影响进程查看和 Chromium，5 项失败。按隔离测试环境复跑 13 项通过，随后 21 个测试文件共 89 项，87 通过，默认跳过真实 COS 和模型两项。模型另列实测。 |
| `p0-integration-54e163bb/integration-evidence.json` | 本机双仓两批独立的真实签名 HTTP、浏览器和临时库，8 项拒绝，重复查账仍为 4 行。二次清理无新增动作，10 个服务均停止，本批临时文件、数据库及 Redis 键无残留，对照记录保留。 |
| `p0-isolated-load.log` | 22/22 隔离负载测试。30 条批量任务，峰值 RSS 约 2.27 GiB，工作目录约 330 MiB，临时目录及容器清理通过。仅说明本机测试负载。 |

双仓均在隔离库演练升级与两次恢复，见 `p0-db-opt-effective.log` 和 `p0-db-platform-effective.log`。业务从 `b6b0b6e5` 的 58 份迁移经 `8d273456` 的 85 份升至 95 份，中台从 `254c672c5bb1` 的 15 份升至 26 份。新增 37 和 11 份 SQL，无同名改写。旧库分别核对 139 表 2224 项角色检查、25 表 50 项角色检查，行摘要、所有者和权限一致。重复迁移无变化。未确认的空空间和币种不明均以 23514 拒绝。

构建标记修复 `0861418f` 只排除本批暂移的旧产物，真实修改仍标脏。两仓独立干净树与六个本机构建目录见 `p0-delivery-proof.log`、`p0-evidence/artifacts.tsv`。本机快照供校验，服务器制品须按目标环境独立验包。手册 11 段命令已通过 Bash 语法检查，临时目录验证切换、错误目标拒绝、回退及探针拒绝版本偏差，见 `p0-command-doc.log`。未执行服务器命令。

保留 18744 原代理及四件留存样本，保留 55735 已有数据和编辑进度。切换前须停写、核既有任务、备份、异库恢复并确认账户和授权。切换后如有新写入、扣款或对象变化，先保护两边数据并核对增量，不直接回退覆盖。

<a id="p0-candidate-1230"></a>

## 12 月 30 日部署前候选核验（P0 01–05 延续）

**结论：可提交为非公开内测下一候选，停在部署前。** 本轮只做本地集成、离线与隔离复验，未推送、未部署、未修改生产或覆盖已有数据，未发起付费调用。线上仍运行业务 `cf81afa86425` 与中台 `897b215ba4ea`，下一版切换须另行审批并按[巡检与恢复手册](../../../docs/launch-p0-commands.md)核对恢复点和增量。

| 仓库 | 本地候选 | 范围与结果 |
|---|---|---|
| Optisensus | 代码基线 `4d9b4313b5e71f8d1550c9d6f7c595f08dcfef64`，父 `6bc02a540f00d097b15d66c71d4f357be9804228` | 已含质量提交 `a9251ccfa` 及五票实现；本轮追加四票迁移登记、`CY-014` 登记拆分和 `IC-CLIPBOARD-CROSS` 可维护性收口 |
| tc-agent-runtime | `b01b17648fb109f5c03e0b3f6e6eee402812f40f` | 未改产品代码；与业务 10 项契约、版本及缺陷索引一致 |

### 五票增量闭环

| 票据 | 验收结果 | 证据 |
|---|---|---|
| [CY-CC0-CATALOG](../issues/CY-CC0-CATALOG.md) | 受控目录同步、幂等、撤权回退、独立指纹及离线页面通过；受控 DNS 联调 31 次 HTTP 200、缓存 21 页、6 个 WAV 沙箱解码，缓存复跑新增请求 0 | [报告](CY-CC0-CATALOG.md) |
| [IC-CLIPBOARD-CROSS](../issues/IC-CLIPBOARD-CROSS.md) | 跨画布快照、组与内部连线重映射、24 小时、CAS、幂等、撤权、版本固定及三宽双主题通过；失败路径无写入、任务或预留 | [报告](IC-CLIPBOARD-CROSS.md) |
| [CY-HISTORY-REOPEN](../issues/CY-HISTORY-REOPEN.md) | 图书与动画任务关闭重开、最近 20 条、忙时 409、只移关联并保留成片、素材、账务和审计通过 | [报告](CY-HISTORY-REOPEN.md) |
| [CY-HISTORY-FULLTEXT](../issues/CY-HISTORY-FULLTEXT.md) | 按成片版本读取不可变全文，120,000 字符分段完整，120,001 字符明确拒绝，列表不带全文，撤权、乱序与损坏摘要阻断 | [报告](CY-HISTORY-FULLTEXT.md) |
| [CY-LAYER-REPLACE](../issues/CY-LAYER-REPLACE.md) | 受控层目录、同帧多层、单层还原、旧快照兼容、原音轨与 FFmpeg 成片一致，只读角色与窄屏通过 | [报告](CY-LAYER-REPLACE.md) |

### P0 01–05 延续复验

| 清单项 | 本轮实证 |
|---|---|
| 01、02 三台核心功能与 49 项能力 | `.cache/behavior/all.json` 中 IC 17、CY 16、JM 16 共 49 个编号均有行为测试，628/628 通过、零失败；五票另完成 12 项定向 Web 实页回归，三宽双主题、错误与撤权路径均留存截图。原版程序未运行。 |
| 03 原始数据隔离演练 | 复算日志 `.cache/main-thread-1229/final-p0-migration-crosscheck.log`：15 组 10 批 978 件、619111186 字节，179 映射、798 原样保留、1 重复；98 个业务目标重跑新增 0、复用 98；回滚移除 14、保留 84、持有 142，未访问活动数据库。 |
| 04 人民币计费 | 复算日志 `.cache/main-thread-1229/final-p0-orders.log`：21 笔调用中 15 成功、2 单独取回、3 失败、1 待确认；7 笔可比较人民币金额，估价 `4.660000` 元、计算额 `4.472670` 元。两笔历史账单各差 `0.000270` 元。实扣与退款继续待核。 |
| 05 模型回执与成品 | 三份下载成片经 FFmpeg 与交付包复核：口播 480×854、24fps、97 帧、132134 字节，带看 480×854、24fps、96 帧、124558 字节，图书 1080×1920、30fps、88 帧、118399 字节。原单、回执、字幕与音轨摘要见 `.cache/main-thread-1229/final-p0-recheck-media.log`，未知回执不重投。 |

### 门禁、契约与回退判断

- Optisensus `pnpm verify full` 通过：57 个测试文件、483 项测试，迁移自测 22 项、浏览器 4 项，Python 84 项及 65 个子测试通过。新版行为 74 项、816 条通过；容器权限 30 次越权拒绝及 Redis 队列通过；形式化、类型、Knip 通过；架构 39 项测试通过且 `newDebt=0`。
- 6 个严格迁移门禁 `IC-CLIPBOARD-CROSS`、`CY-HISTORY-REOPEN`、`CY-HISTORY-FULLTEXT`、`CY-CC0-CATALOG`、`CY-001`、`CY-003` 全部通过，每项样例一致 71/78、待定 4 项、浏览器 4 项通过，保留 IC-006、CY-011、JM-005 三项未授权原版回放。
- 两仓 `quality:pair` 10 项契约及缺陷索引通过。中台同提交既有 `platform:verify` 记录 SDK 33、数据库 74、API 1270、媒体 Worker 162 项全部通过，11 项独立启动、鉴权、切换和回退演练通过。
- 当前仅达“非公开内测部署前候选”状态，不签公开 QA-FINAL。切换前须保护新增写入、停写、备份、隔离库恢复并重核账户、授权、原单与对象增量。回退不能直接覆盖现库，应按手册恢复到新空库并同步恢复服务配置，先核中台再恢复业务。

### 保留风险

- `CY-REMOTION` 自动渲染及其许可登记尚未闭环，公共发布许可仍需最终确认。
- 实扣和退款渠道证据不足，全部未知项保持待核。不能以估价、余额或计算额代签全额对账。
- OpenGameArt 默认系统 DNS 解析到保留地址 `198.18.2.125` 并被安全策略拒绝；真实联调仅在受控进程注入公网解析后通过，默认策略未放宽。
- 页面验证仅覆盖 Chromium。既有 `ui-004-canvas-browser` 仍把画布宽度断言为视口全宽，当前 295px 侧栏下为 `1145/1440`，不属于本轮 P0 门禁，未修改或放宽该断言。
- 本轮无真实生产切换、无原版程序运行、无外联付费任务，也未验证全站视觉或跨浏览器矩阵。
