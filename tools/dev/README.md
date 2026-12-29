# 开发环境与验收

从 Optisensus 仓库根目录运行。Node 26.14.0 与 pnpm 11.21.0 已固定，另需 Git、Python 3、带 libx264、libvpx、AAC 和 scale reset_sar 的 FFmpeg 及 FFprobe。另需 uv（CI 使用 0.13.15）管理项目 Python 3.12+。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm preview:install
pnpm python:sync
pnpm exec playwright install --only-shell chromium
pnpm hooks:install
pnpm run doctor
pnpm verify
```

离线原型拥有独立锁文件。首次检出或更新原型依赖后执行 `pnpm preview:install`，本机缓存齐备时可追加 `--offline`。打开 HTML 本身无需安装。检查脚本只核对依赖版本。原型复验输出在 `docs/prototypes/redesign/.cache/evidence/`，不自动覆盖负责人确认的截图或录屏。

用 `pnpm run doctor` 避开 pnpm 同名内置命令。`pnpm doctor:local` 另查 Git 钩子、两仓抽帧协议、Docker、Compose 和 Tailscale，报告与截图存于 `.cache/doctor/`。自检只确认本机依赖。

### MP-DEPTH 与 JM-008 运行依赖

IC-015 与 IC-016 共用 30 fps 工作片，深度推理走 MP-005。业务 API 用 NumPy 和 OpenCV 提取前景运动、补偿相机运动。JM-008 还用同一环境和 OpenCV 随包的 `haarcascade_frontalface_default.xml` 检测灰度采样帧中的正脸，供自动取景使用。构建与发布都按 `tools/dev/api-python-workers.mts` 核对脚本。部署时保留 `apps/api/dist/depth-flow.py` 和 `apps/api/dist/jm/reference-face.py` 及其对应的 JS 文件。

宿主安装 FFmpeg、FFprobe 和 Python 3.12+，FFmpeg 需要 H.264、HEVC 解码和 libx264、FFV1 编码。合成验收还需要 libx265 编码。

开发机的 `pnpm python:sync` 已包含 depth 组。只装运行依赖时在独立发布目录执行以下命令，避免移除开发环境工具。

```sh
uv sync --locked --only-group depth
export OPTISENSUS_DEPTH_PYTHON="$PWD/.venv/bin/python"
"$OPTISENSUS_DEPTH_PYTHON" -I -B apps/api/dist/depth-flow.py --check
"$OPTISENSUS_DEPTH_PYTHON" -I -B -c 'import cv2, cv2.data, sys; sys.exit(cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml").empty())'
```

服务进程使用 `OPTISENSUS_DEPTH_PYTHON` 指定的解释器，缺省取仓库根目录 `.venv/bin/python`，Windows 取 `.venv/Scripts/python.exe`。自检只验证脚本与 Python 依赖可加载，交付还要验证真实编解码及两仓回环。依赖不可用时须在送单前明确失败。

## 日常命令

根目录 `node --run check` 与 `pnpm check` 同脚本，前者启动更快。架构报告和提交钩子只缓存历史依赖图，工作区和暂存区各自重查。基准提交、Node 版本、平台、依赖锁、包清单、TS 配置、边界配置或基准脚本变化，以及缓存校验失败时重建。

| 命令 | 作用 |
|---|---|
| `node --run check` 或 `pnpm check` | 自有 JS/TS 的 Oxlint 类型感知规则、Oxfmt、依赖边界、TS 7 检查，Python 的 Ruff、ty 和 Import Linter。只读检查并行执行，提交钩子等所有进程结束后再清理快照。 |
| `pnpm fix tools/dev/doctor.mts` | 仅修复明确列出的自有代码文件，然后重跑工作区检查。 |
| `pnpm knip` | 查未使用的导出与依赖。新入口要在对应工作区声明。 |
| `pnpm test` | 并行运行契约与 React 测试、媒体验证及 Python 测试。契约组先生成并编译类型。 |
| `pnpm test:python` | pytest 串行运行，适合当前小规模用例。 |
| `pnpm test:python:parallel` | pytest-xdist 使用两个进程。新增测试应隔离临时目录和外部资源。 |
| `pnpm verify` | 同步 Python 环境后并行执行 doctor、check、Python 严格检查、Knip、public:check 和迁移机制自测。通过后并行执行接口兼容性检查、架构报告、测试和[迁移对照与 Chromium 验收](../migration/README.md)。离线迁移不回放原版；原版对照仅在取得单项授权后另跑 `pnpm migration:gate`。每组等待全部任务结束，任一失败会阻断后续步骤。成功时只显示摘要与日志路径，失败保留尾部诊断；完整日志见 `.cache/verify/<ID>/run.log`。 |
| `pnpm audit:all` | 并行联网审计 Node 与 Python 的生产及开发依赖。pip-audit 使用 uv 按锁文件创建的独立环境。发现漏洞或任一审计未完成都会失败。 |
| `pnpm e2e` | 重新生成迁移报告并执行离线浏览器场景，包含新版对照和机制自测，默认不回放原版。 |
| `pnpm test:containers` | 本机隔离容器的 PostgreSQL 事务、表访问隔离和 Redis 测试控制键夹具检查，不使用业务数据库；Redis 仅作测试夹具，不参与生产队列。 |

### 社区规则与格式化

JS/TS 使用 npm 的 Oxlint 和 oxlint-tsgolint，保留独立的 TS 7 严格检查。参考 heirloom-lite 的 Promise、TS 注释和 Vitest 规则，结合 tc-agent-runtime 的类型感知检查，拦截未处理的 Promise、误用异步回调、无说明的类型豁免、遗漏断言匹配器和误留的 `test.only`。Node 测试运行器管理 `node:test` 的测试注册，其他异步调用仍检查。Oxfmt 负责排版。

Python 从 PyPI 安装，项目专用 `.venv` 由 uv 按 uv.lock 精确同步，会移除未声明的包。依赖变化后运行 `pnpm python:sync`。用 `uv run --locked docs/build.py` 生成文档。系统 Python 3.9 可运行文档检查，项目质量工具用 .venv 的 Python 3.12+。内置规则覆盖 Pyflakes、isort、flake8-annotations、Bugbear、pyupgrade、comprehensions、simplify、refurb 和无效豁免。直接使用 Ruff Format。升级时同步 ruff.toml、pyproject.toml 与 uv.lock。

`pnpm fix tools/dev/quality.mts docs/check.py` 可混合指定文件。只对指定路径应用安全修复与格式化，然后复查工作区。检查排除 `references/`。ty 检查自有 Python 文件。Import Linter 限制 docs 与 tools 互相导入和同级循环。新增 Python 根目录要同步扩展 pyproject.toml 与 deptry 命令。`tools/migration/tests/` 允许引入 pytest 等开发依赖，不参与 deptry 生产依赖检查，仍受类型、格式及模块边界检查。React 19 与 jsdom 仅作为测试依赖，实际浏览器流程仍由 Playwright 验证。

本仓 `core.hooksPath` 使用 `.githooks`。提交时先检查 .env 文件、参考快照保护和暂存区空白错误。仅修改 docs 或 .scratch 下的 Markdown、根目录 README.md、AGENTS.md 和 docs/Optisensus.html 时跳过源码检查。其他提交按暂存区内容构造独立快照，运行全部代码检查，不自动暂存或格式化。首次启用若发现已有钩子会停止并保留原配置。在当前仓库撤销本次安装可用 `git config --local --unset core.hooksPath`。

## 推送与 CI

GitLab 是日常开发仓库（`origin`），GitHub 是按需更新的公开副本（`github`）。两端使用同一条提交历史。真实地址和凭据放在本地 `.env` 或部署环境变量中。提交检查会拒绝纳入 `.env` 和 `.env.*` 文件。

- 日常在跟踪 `origin/main` 的 `main` 上运行 `git push`，只推送到 GitLab。
- 需要更新公开副本时，运行 `git fetch github`，用 `git log --oneline github/main..main` 和 `git log -p github/main..main` 核对所有待公开提交。确认后运行 `git push github main`，一次同步积累的提交，保留原提交号。
- GitLab 执行 CI，GitHub 仓库没有 Actions 工作流。推送成功后，在 GitLab 的流水线页面按提交号查看检查结果。

### GitLab Runner

分支推送和合并请求共用 `verify` 任务。GitLab 按 `optisensus-docker` 标签派给本项目专用的 Docker Runner。Runner 常驻 Mac 的 `colima-optisensus` 虚拟机，登录后由 `com.optisensus.colima` 启动。机器休眠、离线或虚拟机停止时，任务会排队等待。

每次任务使用独立容器。镜像预装 Node.js、pnpm、Python、uv、Python 依赖缓存、FFmpeg、中文字体及 Playwright 对应的 Chromium。Runner 给 `/pnpm` 分配持久卷，安装时将 pnpm 校验元数据缓存到 `/pnpm/cache`，优先用本地包缓存，按锁文件重建依赖，再并行执行 `pnpm verify` 和联网的 `pnpm audit:all`，两项均须通过。GitLab 按分支和保护状态缓存 `.turbo/cache/`，锁文件或 turbo.json 变化后更换缓存键。缺少缓存时重新执行。报告、截图和契约类型声明保留 7 天。

在宿主机查看状态，可以用下面两条命令。管理容器使用独立的 `optisensus-gitlab-runner-config` 卷保存注册信息，只有管理容器接入 Docker 套接字。

```sh
colima status optisensus
docker --context colima-optisensus ps --filter name=optisensus-gitlab-runner
```

### 更新 CI 镜像

升级 Node.js、pnpm、Playwright 或系统依赖时，先在 Runner 所在的 Docker 环境构建新标签，再让 `.gitlab-ci.yml` 引用它。更换 Node.js 时同步更新 `ci-setup.sh` 中的两套架构校验值。普通依赖变化由 pnpm 按需下载。构建从本地提交读取下列文件，需能访问 Ubuntu、Node.js、npm 和 Playwright 下载源。

```sh
git archive --format=tar.gz HEAD .node-version package.json pnpm-workspace.yaml pnpm-lock.yaml pyproject.toml uv.lock \
  tools/contract-gen/package.json tools/dev/ci-setup.sh tools/dev/ci.Dockerfile |
  colima ssh -p optisensus -- docker build -f tools/dev/ci.Dockerfile -t optisensus-ci:node26.14.0-pw1.66.1-v4 -
```

Runner 只使用本机已有的 `optisensus-ci:*` 任务镜像。先在开发分支验证新镜像，仍有分支依赖的旧标签需保留。

Linux 小内存主机上，Knip 的实验性解析模式可能因申请 6 GiB 缓冲区而失败。可运行 `KNIP_DISABLE_RAW_TRANSFER=1 pnpm verify` 使用常规解析模式。CI 已启用此设置，检查规则保持一致。

## DATA-001 随包资料

只读清点在受控本机运行。按 [原包指纹](../../docs/baseline/release-sha256.txt) 选取三份发布包，补充教程单列为 `tutorial`。每次指定未使用过的报告路径，报告不列原文件名及正文。

```sh
.venv/bin/python -B -m tools.bundle_scan --source ic --archive "$ARCHIVE" --report "$NEW_REPORT"
.venv/bin/python -B -m tools.bundle_release --source ic --archive "$ARCHIVE" --version 1 --report "$PREVIEW"
.venv/bin/python -B -m pytest -q tools/bundle_scan tools/bundle_release
```

来源可选 `ic`、`tutorial`、`cy` 或 `jm`，各自独立编号。先用预览报告核实批次摘要 `release`、来源 ID、媒体引用、许可和归属。预览不写媒体。只有需要绑定已确认的私人资料时才在两步都传同一 `--target-user-id`。本次四份输入不需绑定。批次与账号、版本、内容及审核结果绑定，任一变化都须重新核对。

核准后才能预置。将已核对的摘要填入 `REVIEWED_RELEASE`，为 `PRIVATE_ROOT` 指定仓库和 Web 静态目录以外的私有绝对路径，报告使用新路径。不得从尚未核对的预览自动提取摘要并发布。

```sh
.venv/bin/python -B -m tools.bundle_release --source ic --archive "$ARCHIVE" --version 1 \
  --stage "$PRIVATE_ROOT" --expect "$REVIEWED_RELEASE" --report "$STAGE_REPORT"
```

预置不发布。仅核准的资料进入私有目录，目录权限 0700。未绑定的个人素材暂缓，共享原件保留。相同字节按摘要复用，引用、可见范围和版本分别保留。业务 API 用 `OPTISENSUS_BUNDLE_ROOT` 指向受控、只读、非静态、仓库外的目录，内含 `manifests/<批次摘要>.json` 和 `objects/<内容摘要>`。保留旧对象供已保存的副本读取。缺配置时预检返回 503，不配置该目录也能使用现有工作台。

平台管理员登录后，在工作台的「资料发布」输入批次摘要。先预检，确认来源、版本、账号、可用数量与待核原因后再发布。校验失败时不能部分提交，修复材料后重新预检。请求超时先查发布记录。更新使用同一来源更高的完整版本，撤回会停止新取用，历史副本仍可读。只能通过已开通工作台取用，不能将目录映射成公共下载地址。原始包、私有目录、未脱敏清单与媒体均不入 Git。见 [DATA-001 证据](../../.scratch/delivery/evidence/DATA-001.md)。

## 两仓契约

中台 `platform/contracts` 与本仓分别锁定十份契约。MP-002 为 0.3.0，包含显式放弃未登记写入和仅限清理身份的孤儿查询。业务副本位于 `apps/api/contracts/mp-002`。MP-003 的原版、v2、v3、v3.1、v3.2 分别为 0.1.0、0.2.0、0.3.0、0.3.1、0.3.2。0.3.2 增加音视频时间裁剪，最短 500 毫秒。MP-005 为 0.8.0，MP-006 为 0.5.1，MP-CNY 为 1.0.0，MP-COST 为 0.8.0。`pnpm contract:compare` 默认只读比较相邻的 `../tc-agent-runtime/platform`，也可传入另一检出目录的 `platform` 路径。单仓用 `pnpm test:contract` 核对本地副本、固定摘要、请求、结果及异常样例。

更新时先审查提供方协议，再同步消费端 JSON 和 `pin.json`。`pnpm contract:types` 通过 Turborepo 在 `.cache/contracts/` 生成五版 MP-003 的 `.d.ts` 声明。生成和 TS 7 严格检查复用本地任务缓存，契约、生成工具、Node 版本或锁文件变化时重新执行。工具使用 TS 5 生成 API，依赖扫描使用 TS 6，项目和生成声明均由 TS 7 检查。

新增 API 或 Web 用例后运行 `pnpm test:registry` 检查测试清单。`pnpm --filter @optisensus/api test:cos` 仅验本机存储模拟。鉴权、幂等、授权过期和跨仓通信见 [QA-RUNTIME](../../.scratch/delivery/evidence/QA-RUNTIME.md)，真实存储的前置和验收范围见 [ENG-COS](../../.scratch/delivery/issues/ENG-COS.md)。

## 远端测试入口只读核对

`tools/dev/remote-env.mts` 用于 ENG-ENV 开工前的只读核对：先查本机配置与网络，再按需确认目标设备，不改动 SCRM 或远端服务。脚本只从 `.env` 读取 `TC_PLATFORM_SERVER_IP` 与 `TC_PLATFORM_BASE_URL`，忽略其他键；不读取、输出任何密钥或令牌。

- 本机检查：Tailscale 状态与目标节点、私网域名解析、TCP 端口、TLS 证书主机名匹配、公网 IP 对应、目标设备资源与端口占用。默认不连接远端。
- 远端检查：只有显式 `--ssh` 才以 `BatchMode=yes`、`StrictHostKeyChecking=yes` 连接设备私网地址，并只执行固定白名单的只读命令（如 `hostname`、`tailscale ip -4`、`uname`、`free`、`df`、`ss -ltn`、`docker ps` 与 `tailscale serve status`）。不使用 sudo，不写入远端文件或数据，不启停服务，不触碰既有应用。
- 平台入口：仅在配置了私网 HTTPS `TC_PLATFORM_BASE_URL` 时，无凭据 GET `/health`、`/version`、`/ready`（带合成 `X-Trace-Id`）与 `/v1/identity/probe`，核对身份拒绝、版本、就绪与 Worker 状态。

```sh
node tools/dev/remote-env.mts --help
node tools/dev/remote-env.mts
node tools/dev/remote-env.mts --ssh
pnpm exec vitest run tools/dev/remote-env/*.test.mts
```

报告输出 JSON，包含 `checks`、`blockers`、`minimalSteps` 与 `acceptance`。退出码 0 为只读条件就绪，1 为存在阻断，2 为参数错误。阻断时保留缺失项与最小配置步骤，不视为远端通过；授权身份与取帧 11 跨机记录不由本脚本验证。本轮没有真实 COS 测试环境，对象存储统一使用本地 COS 文件系统模拟器，并在报告中保留“真实 COS 未验证”的警告，不将其宣称为已通过。测试仅使用合成名称、合成 IP 与本地合成服务。

## 本地 Docker

本机使用独立的 Colima 配置，保留 Docker 默认上下文。首次启动与恢复使用同一命令。

```sh
colima start optisensus --runtime docker --cpus 2 --memory 4 --disk 30 --mount none --activate=false --vm-type vz
docker --context colima-optisensus version
pnpm test:containers
```

macOS 使用 `colima-optisensus`，Linux 使用本机 `default`。每次测试创建唯一 Compose 项目，禁用外部网络和端口映射，数据写入临时文件系统。结束时清理当次容器和卷。维护时确认 Runner 空闲再运行 `colima stop optisensus`。

## 架构检查与维护性报告

运行 `pnpm architecture`，用浏览器打开 `.cache/architecture/index.html`。同目录的 `report.json` 可供工具读取。GitLab 的 verify 任务保留这两个文件 7 天。报告包含自有文件路径和行号，不保存重复片段原文。不要公开上传内部报告。

- **阻断**　`pnpm check` 运行 dependency-cruiser、项目规则和 Import Linter。`pnpm verify` 包含上述检查和报告生成，检查失败、扫描进程报错或超时均失败。架构违规先查看 `.cache/imports.json` 的 summary.violations。单独运行报告时查看 `.cache/architecture/dependencies.json`。能否阻止合并还取决于 GitLab 的合并设置。
- **JS/TS**　规则见 tools/migration/boundary.cjs 和 policy.mts。禁止循环、导入 references 或中台源码、跨工作台依赖以及 platform、engines、packages 反向依赖 modules。同工作台跨功能仅经 web、api、contracts 根入口。检查本地转发链，限制 domain 和 application 依赖框架或外层实现、网页使用服务端资源、业务直接导入已登记的模型 SDK。新供应商须同步补规则和正反例。类型导入也参与检查。
- **Python**　pyproject.toml 中 docs 和 tools 相互独立，同级禁环，禁止依赖快照、中台源码与已登记的供应商库。新增 Python 根包时同步扩展检查。静态导入分析无法覆盖拼接 URL、动态加载、直接 SQL 或实际权限。
- **预警**　JS/TS 使用独立的 Oxlint 配置，圈复杂度 10、嵌套 4 层、参数 5 个、函数 60 行、文件 400 行，行数排除空行和注释。Python 用 AST 和词元检查同样的嵌套和有效行数，另用 Ruff 的 C901、PLR0912、PLR0913、PLR0915 检查复杂度、分支、参数和语句数。已有问题提醒评审，新超出的维护性问题阻断完整验证。
- **重复**　[jscpd](https://github.com/kucherenko/jscpd) 随锁文件安装，扫描自有 JS/TS、Python，含测试。最低 5 行、50 个词元，小文件可能不计入。全量采用工具口径。新增重复率按重复片段覆盖的新增或修改行去重后除以全部新增或修改行，含未跟踪源码，超过 3% 提醒评审。工作台之间须确认语义、权限与结果一致才考虑复用。
- **比较**　优先使用 ARCH_BASE 指定的提交 SHA，其次使用 GitLab 合并请求基准、推送前提交。本机默认 HEAD。无新增、基准全零或浅克隆缺失基准时不显示增量比例。依赖图按 JS/TS 目录去重，出向占比等于出向数除以出入向总数。热点取当前可见的最近 100 次涉及现存源码的非合并提交，共同修改忽略涉及超过 15 个现存源码文件的提交。样本少时仅作定位参考。
- **部署选择**　当前不引入 [SonarQube 服务和数据库](https://docs.sonarsource.com/sonarqube-community-build/server-installation/from-zip-file/overview) 或需要授权的 [CodeScene CLI](https://helpcenter.codescene.com/articles/0611544-how-to-install-the-cli-tool)。跨仓统一质量管理或历史分析需求明确后再评估。

### 深模块评审

`pnpm verify architecture --deep` 生成带评审候选的 HTML，证据保存在本轮 `architecture/`。按需用下列选项替换 `--deep`。脚本读取 `pnpm --silent verify architecture --matrix --json` 的 `view` 字段。一次选一项。

| 选项 | 结果 |
|---|---|
| `--matrix` | 行引用列。按跨目录 JS/TS 文件对计数，同一对重复导入只算一次。JSON 只列非零格 |
| `--diff` | 相对 Git 基准的文件和目录依赖增删、出向增长。没有基准时变化为 null |
| `--hotspots` | 最近最多 100 次相关非合并提交的修改热点和共同变更。超过 15 个相关文件的提交不计配对 |
| `--erosion` | 检查跨功能例外新增、移除、重复及未使用，列出公共目录膨胀、出向增长和新债务 |
| `--fitness` | 运行边界、循环、权限、声明、预算、回归选择、矩阵等六组架构测试 |
| `--deep` | 另列候选接口及模拟删除的直接和间接影响。选择绿色格查看目标目录。仅假定移除直属文件，包含测试引用，不改文件 |

架构调整前读[领域词汇表](../../GLOSSARY.md)和 [ADR](../../docs/adr/0003-architecture-review.md)。按近期变动与跨目录调用量选候选。用 Matt 的 `codebase-design` 核对调用方必须知道哪些规则，比较保留、移除与收拢实现的成本。单一调用方可能合理，引用多也不能单独证明接口有问题。

显式架构评审可用以下提示词。使用本机 Matt 技能时保留原始文件，未注册斜杠命令的环境可读取本机同名 SKILL.md。报告只给建议，改动另按授权执行。

```text
/improve-codebase-architecture 只读评审本次 --deep 的候选。对照术语与 ADR，从调用方追到公开入口，列出泄漏的规则、删除后的职责去向、两种接口方案、行为测试和回退条件。不要改业务代码或派发线程。
```

### 提交前与基准对比

安装本仓钩子后，提交时从 Git 暂存区构造副本并运行 docs/check.py，包含工单核验。仅文档变更到此结束。代码提交继续执行以下检查。先检查当前全部依赖边界，再与 HEAD 对比 JS/TS 本地文件引用。引用目录数量增加时提示原值和现值。首次提交没有基准时仍检查全部边界。用 `ARCH_BASE=$(git rev-parse HEAD~1) pnpm architecture` 可在有父提交时比较上一版。报告使用当前解析规则扫描基准源码，不运行旧版本脚本，统计仓库内可解析的文件依赖。外部包升级、运行时动态引用不在图中。

Python 的 `# type: ignore`、`# ty: ignore`、`# pyright: ignore` 和常见 Pyright 降级指令需追加第二个 `#` 和原因，至少三个文字字符。例如 `# type: ignore[attr-defined]  # 上游 SDK 缺少声明`。说明通过后仍需通过类型和无用豁免检查。

### 表访问隔离

`tools/dev/ownership.json` 按 [ADR 0004](../../docs/adr/0004-real-table-ownership.md) 采用 Route A：保留现有文件位置，用登记表、源码映射和显式边界确定逻辑归属。当前登记 `roles.mts` 与中央 Prisma schema 对应的 139 张真实表（auth 8 张、business 131 张），owner 覆盖 `platform/auth`、`platform/identity`、`platform/project`、`platform/assets`、`platform/templates`、`platform/canvas` 及后续接入的 books、delivery、gallery、imports、jm、library、observability、workflows。新增表、迁移或访问文件须在同一提交登记。

```json
{
  "tables": [
    {
      "owner": "platform/identity",
      "schema": "business",
      "table": "invitations",
      "model": "invitation",
      "role": "identity_app"
    }
  ],
  "sources": {
    "platform/identity": ["apps/api/src/access-invitation-store.ts"]
  },
  "boundaries": {
    "admin": ["infrastructure/database/src/fixture.mts"],
    "test": ["infrastructure/database/support/"]
  }
}
```

- `tables` 的 `model` 是 Prisma 客户端访问名（对应 `roles.mts` 的 `delegate`），不是 PascalCase 模型名。schema 默认 public，其他 schema 必须显式登记并在 SQL 和 Prisma `@@schema` 中指定。按 schema 与 table 组合判定表归属；同一访问名可在不同 schema 登记，同 schema 仍冲突。一个模块可拥有多张表，角色不能跨模块共享。
- `tables` 不能为空。`sources` 必须覆盖每个有表的 owner，列出源码文件或目录前缀，且不同 owner 之间不得重叠。登记映射决定文件归属；没有登记的文件不能访问真实表。`boundaries.admin` 仅允许 `infrastructure/database/src/` 下的数据库管理源码，`boundaries.test` 仅允许 `infrastructure/database/{support,test}/` 下的测试工具；两者都不得覆盖 `infrastructure/database/prisma/` 或源码映射，避免用整目录跳过检查。
- 只有中央 Prisma schema 和中央 SQL 迁移可声明已登记对象：根目录 `prisma/`、`migrations/` 保留兼容，新增支持 `infrastructure/database/prisma/<schema>/schema.prisma` 与对应 `migrations/**/*.sql`，按 schema 只允许该域已登记表。嵌套迁移只能操作当前模块登记的表，apps 下无表所有权。SQL 未加引号按小写匹配，加双引号区分大小写；SQL 注释先剔除。
- `pnpm check`、提交钩子和架构报告检查 apps、modules、platform、engines、packages、devices、prisma、migrations、infrastructure/database（排除 generated）下的常见 SQL 和 Prisma 访问。Prisma 检测按已登记 delegate 识别任意接收者名称（如 `templateClient`、`businessClient`、`assetsClient`、`transaction`、`transactionClient`），不依赖 `prisma`/`db`/`tx`/`client` 固定名称；未登记 delegate 在接收者名称呈客户端风格时仍会拒绝。字面量或动态中括号模型访问、客户端风格接收者的解构、模板字符串动态 SQL、`$queryRawUnsafe`/`$executeRawUnsafe` 会阻断。
- 仍未覆盖的静态边界：解构或中括号访问中的非常量别名、任意非客户端风格接收者访问未登记 delegate、间接包装与延迟访问、字符串拼接 SQL、正则误判注释或复杂 SQL，以及 Better Auth 内部适配器的动态访问。`infrastructure/database/support/`、`infrastructure/database/test/` 与 `sources`/`boundaries` 显式登记的管理测试文件跳过静态检查；`infrastructure/database/src/prisma.mts` 的动态角色计数与 `roles.mts` 的模型映射不在静态访问检测内。发现差异时先增加回归样例，再收窄边界。
- 一致性测试 `infrastructure/database/test/ownership-registry.test.mts` 已纳入 `@optisensus/database` 默认 `test` 脚本，核对 `roles.mts`、`ownership.json`、两个 Prisma schema、中央迁移建表与 `GRANT` 授权；未登记的真实模型、迁移表、缺失/错误角色授权或超出最小 DML 的 `GRANT` 都会失败。
- `pnpm test:containers` 单独启动本地隔离容器。三个合成运行角色各自读写自己的表，对另外两张表分别执行 SELECT、INSERT、UPDATE、DELETE 和 TRUNCATE，必须得到 PostgreSQL 权限不足错误。最后回滚并清理容器。该命令独立于 `pnpm verify`，无需在提交时启动 Docker。
- 真实表上线前必须按登记分配最小权限的运行角色，隔离迁移账号。再以真实迁移和业务入口运行集成测试。登记文件本身不会改变实际数据库授权；静态登记与隔离测试不能替代真实服务端入口的集成验收。

### 依赖与接口回归

- `pnpm check` 和本机代码提交钩子按工作台与功能名检查模块环。即使两个功能分别从不同文件调用对方的公开入口，也会阻断。modules 仅允许 infinite-canvas、cy-studio、jimeng。modules、platform、engines、packages 不得反向引用 apps。无法解析的导入会失败。快照、中台路径由专用禁用规则报告。仅 tools/migration/imports.ts 中codemod/ast-grep/langs/tsx 类型入口交给 TS 7 校验。
- [ast-grep](https://ast-grep.github.io/guide/project/lint-rule.html) 使用锁定的 Node 绑定，检查业务 JS/TS 中已登记模型服务的 URL 字面量及公开入口直接再导出内部路径。规则见 tools/migration/patterns.mts。无法覆盖动态拼接、运行时配置或先导入再改名导出的全部情况。
- `pnpm contract:install` 使用 curl 和 tar 缓存 [oasdiff 1.46.0](https://github.com/oasdiff/oasdiff/releases/tag/v1.46.0)，解包前验证 SHA-256。已登记二进制摘要的 macOS 平台复用前直接校验可执行文件，其他平台仍校验归档并解包。运行 `pnpm contract:breaking` 或 `pnpm verify` 时只在已有 contracts/*/openapi.json 变化时调用。检查删除整份契约及错误级破坏性变更。首次使用需要联网下载工具，比较在本机进行，只允许文档内引用。新契约没有旧版可比，仍需契约测试。
- 比较基准依次为 ARCH_BASE、合并请求基准、推送前提交、本机 HEAD。全零基准使用 HEAD。可用 `pnpm contract:breaking compare 旧文件.json 新文件.json` 单独检查。两仓锁定版本和摘要一致性仍用 `pnpm contract:compare`。
- `pnpm test:mutation` 使用 [StrykerJS 和 Vitest](https://stryker-mutator.io/docs/stryker-js/vitest-runner/) 对 tools/migration/cycles.mts 执行变异测试。无参数时由 Turbo 复用本机相同输入的结果，未命中时强制重测全部变异。显式参数直接传给 Stryker。需要独立核验或改动未登记的环境时用 `pnpm test:mutation --force` 全量重跑。打开 `.cache/mutation/index.html` 查看幸存改动，优先补行为测试或删除冗余逻辑。该命令独立于日常检查和提交钩子，得分只反映指定文件。扩展范围时同步调整 stryker.config.json 、tools/dev/mutation.config.mts 和 turbo.json 中的输入列表（含间接依赖），并保留快照、私有文件和环境文件排除项。

## 增量回归与架构治理

- `pnpm affected --plan` 读取 HEAD 或 ARCH_BASE、暂存和未暂存差异以及未跟踪文件。用 `pnpm affected` 跑工作区检查、公开接口预算和选中的测试。变更共享配置、删除文件、快照状态异常、基准缺失、没有变化或存在未登记的末端调用方时回退到 `pnpm verify`。暂存区由钩子单独检查。动态路由、字符串拼接与网络调用需显式登记。
- 在 `tools/dev/regression.json` 中将任务映射到调用方路径。media 运行本地代理测试，player 选择带 @player 的浏览器场景。新增任务可用 `unit:测试路径` 或与 Playwright 标签对应的编号。当前 Vitest 覆盖 tools/dev、contracts，浏览器用例在 tools/migration/browser.spec.mts。业务套件落地时同步扩展发现范围。离线环境拦截 HTTP 和 WebSocket 请求，关闭 Service Worker，失败保留追踪文件。
- 同工作台跨功能授权登记在 `tools/migration/allowed.json`，每项为 `工作台/调用方 -> 工作台/提供方`，默认空。登记不会解除跨工作台、私有入口和分层禁令。
- `pnpm public:check` 运行 TS 7 项目引用构建，当前 cycles 和 policy 各自输出声明至 .cache/public。按文件与 tools/dev/api 核对，任何声明变化均需评审，包括兼容性增加。可用 `git diff --no-index tools/dev/api/policy.txt .cache/public/policy/policy.d.mts` 查看。新增单元时同时更新 tsconfig.modules.json、子项目引用和 public.mts 的比对清单。
- `tools/dev/assets.json` 按文件分别 gzip 后求和。当前只覆盖本地播放器，预算暂定 4096 字节。应用构建产物落地后按路由登记首屏 JS、CSS 和共享块，重新核定预算并验证生产构建。
- 架构报告保留最近 30 次本机扫描，按目录展示直接和间接调用方。目录内文件按无向引用分组，独立组多可能意味着职责分散。公共目录超过 20 个文件或 5 组时提醒。维护性问题按文件、规则、消息和出现次数与 tools/dev/debt.json 比较，超出存量即阻断架构检查和完整验证。消除旧问题后同步评审缩减基线。
- `pnpm perf` 逐项预热，再串行各测 5 次 Node 原生脚本入口。有暂存源码时额外测实际提交检查。目标为日常 300、架构及提交各 500、常规测试 1000、完整验证 4000 毫秒以内。相对上次中位数增加超过 20% 且增加超过 50 毫秒时提示回退。再运行 `pnpm architecture` 刷新报告。耗时受负载与缓存影响，超时或执行失败不会被计作成功。
- `pnpm knip` 使用本地 Turbo 缓存，`pnpm unused:check` 直接重跑。完整验证仅在同一进程内复用通过的当前依赖图、Import Linter 与 TS 检查，核对输入指纹。原始快照在版本与工作区检查通过后复用静态索引，分析器、锁文件或快照变化时重建或阻断。原版样例默认不回放，仅在取得单项授权后执行。工具与业务验收范围见 [ADR 0001](../../docs/adr/0001-architecture-checks.md)。

## 性能核对

- `pnpm run doctor` 和 `pnpm doctor:local` 并行查询独立工具与 Chromium，按登记顺序汇总。任何探测失败都保留失败状态。容器验证在同一次 PostgreSQL 会话中执行两组事务，在同一个仅绑定回环地址的测试 Redis 容器内核对控制键夹具读写（生产投递使用 PostgreSQL Outbox/执行队列，不依赖 Redis）。每次仍使用独立容器和临时数据。
- 架构报告并行执行依赖扫描、静态诊断与 Git 历史统计。定向回归复用当次工作区检查返回的图。只查看计划时按需单独解析。离线 Chromium 使用最多两个工作进程，各用例的页面、样片和输出互相隔离。
- `pnpm perf` 评估 Node 入口。比较用户实际等待时间时另测 `pnpm run 脚本名`，记录样本数、范围、缓存和退出状态。变异测试区分缓存、未命中和强制重跑。审计耗时包含网络请求，不缓存安全结论。预览只用合成素材，修复和钩子安装在隔离仓库测量。严格迁移门槛单列未接入项。

## 性质测试与形式化验证

`pnpm test:properties` 测随机输入与状态机。`pnpm formal` 再加 TLC、Lean 审计、Z3 和故障对照。日常检查无需全局 Pstack。见[安装与维护](../../docs/pstack.md)。

## 统一验证

`pnpm verify` 仍运行原工程检查。用 `pnpm verify --help` 查所有命令与副作用。原有脚本可单独运行。示例均在仓库根目录执行。

长输出默认在非交互终端精简：Node 测试入口（API、Web、数据库、扩展、存储驱动、媒体与迁移自测）和 Playwright 使用 `dot`。`OPTISENSUS_TEST_REPORTER=spec` 恢复逐条列表，CI 与交互终端保持完整列表；`pnpm verify --verbose` 显示本轮完整日志。

```sh
pnpm verify quick
pnpm verify affected
pnpm verify workspace CY --dry-run
pnpm --silent verify feature CY-007 --json
pnpm verify coverage
pnpm verify drift
pnpm verify evidence
```

- `full` 允许缺新版。`feature` 和 `workspace` 各执行一轮完整迁移验证，再按编号或前缀严格检查登记样例，待定也阻断。跨仓对照、形式化、数据库、性能与联网审计按需单跑。预演只展示命令、范围和潜在副作用，实际增量范围另看 `pnpm affected --plan`。
- 机器调用用 `pnpm --silent verify 命令 --json`，避免 pnpm 在失败时追加文本。退出码为 0 成功、1 检查失败、2 参数错误、3 环境异常、4 依赖缺失、5 验收阻断、6 超时、7 证据过期或缺失、8 占用。环境和依赖按工具诊断归类，排错须复核日志。
- 运行记录在 `.cache/verify/<ID>/`，包含 summary.json、run.log 及本轮相关报告。日志仅做基础脱敏，禁止生产凭据、私人素材与直接外传。同组检查互斥，确认主进程与登记的子进程组均已退出后自动回收锁。同组互斥由 Node 内置 SQLite 的本地文件锁保护，只用于 CLI。空闲 .guard 文件可保留，遇到 PID 格式异常或权限不足先人工核查。普通检查限时 300 秒，增量回退全量预留 30 秒收尾，统一入口的 affected 总限时 360 秒，性能套件限时 600 秒。
- `coverage` 读取 78 项登记信息，fresh 只表明结果与输入一致。`drift [ID]` 对比指定或最近一次迁移检查的源码、样例、配置、项目技能和文档摘要。review 提醒人工检查未同步文件，无法判定语义等价。过期状态按 unknown 展示。只读查询和预演不留记录。
- 用 `evidence ID` 查结果，`replay ID` 在当前工作树重跑同一命令并写新记录。按[项目技能](../../.agents/skills/verify-optisensus/SKILL.md)处理失败。CLI 给出复现命令和停止信号，修复由获得授权的 Agent 执行。
