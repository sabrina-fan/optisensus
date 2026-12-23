# 开发环境与验收

从 Optisensus 仓库根目录运行。Node 26.14.0 与 pnpm 11.21.0 已固定，另需 Git、Python 3、带 libx264、libvpx、AAC 和 scale reset_sar 的 FFmpeg 及 FFprobe。另需 uv（CI 使用 0.13.15）管理项目 Python 3.12+。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm python:sync
pnpm exec playwright install --only-shell chromium
pnpm hooks:install
pnpm run doctor
pnpm verify
```

使用完整的 `pnpm run doctor`，避免触发 pnpm 自带的同名命令。`pnpm doctor:local` 还检查 Git 钩子、两仓抽帧协议、Docker、Compose 和 Tailscale，将本机报告与截图保存到 `.cache/doctor/`。自检通过只说明本地依赖可用。

## 日常命令

| 命令 | 作用 |
|---|---|
| `pnpm check` | 自有 JS/TS 的 Oxlint 类型感知规则、Oxfmt、依赖边界、TS 7 检查，Python 的 Ruff、ty 和 Import Linter。只读检查并行执行，提交钩子等所有进程结束后再清理快照。 |
| `pnpm fix tools/dev/doctor.mts` | 仅修复明确列出的自有代码文件，然后重跑工作区检查。 |
| `pnpm knip` | 查未使用的导出与依赖。新入口要在对应工作区声明。 |
| `pnpm test` | 生成并编译协议类型，运行 Vitest 契约、React 测试环境、媒体及 Python 测试。 |
| `pnpm test:python` | pytest 串行运行，适合当前小规模用例。 |
| `pnpm test:python:parallel` | pytest-xdist 使用两个进程。新增测试应隔离临时目录和外部资源。 |
| `pnpm verify` | 同步 Python 环境后并行执行 doctor、check、python:strict、Knip。通过后并行执行测试和[迁移回放与 Chromium 验收](../migration/README.md)。每组等待全部任务结束，任一失败会阻断后续步骤。 |
| `pnpm audit:all` | 并行联网审计 Node 与 Python 的生产及开发依赖。pip-audit 使用 uv 按锁文件创建的独立环境。发现漏洞或任一审计未完成都会失败。 |
| `pnpm e2e` | 重新生成迁移报告并执行离线浏览器场景，包含回放和机制自测。 |
| `pnpm test:containers` | 本机隔离容器的 PostgreSQL 事务和 Redis 队列检查，不使用业务数据库。 |

### 社区规则与格式化

JS/TS 使用 npm 的 Oxlint 和 oxlint-tsgolint，保留独立的 TS 7 严格检查。参考 heirloom-lite 的 Promise、TS 注释和 Vitest 规则，结合 tc-agent-runtime 的类型感知检查，拦截未处理的 Promise、误用异步回调、无说明的类型豁免、遗漏断言匹配器和误留的 `test.only`。Node 测试运行器管理 `node:test` 的测试注册，其他异步调用仍检查。Oxfmt 负责排版。

Python 从 PyPI 安装，项目专用 `.venv` 由 uv 按 uv.lock 精确同步，会移除未声明的包。依赖变化后运行 `pnpm python:sync`。用 `uv run --locked docs/build.py` 生成文档。现有脚本兼容 Python 3.9。内置规则覆盖 Pyflakes、isort、flake8-annotations、Bugbear、pyupgrade、comprehensions、simplify、refurb 和无效豁免。直接使用 Ruff Format。升级时同步 ruff.toml、pyproject.toml 与 uv.lock。

`pnpm fix tools/dev/quality.mts docs/check.py` 可混合指定文件。只对指定路径应用安全修复与格式化，然后复查工作区。检查排除 `references/`。ty 检查自有 Python 文件。Import Linter 限制 docs 与 tools 互相导入和同级循环。新增 Python 根目录要同步扩展 pyproject.toml 与 deptry 命令。`tools/migration/tests/` 允许引入 pytest 等开发依赖，不参与 deptry 生产依赖检查，仍受类型、格式及模块边界检查。React 19 与 jsdom 仅作为测试依赖，实际浏览器流程仍由 Playwright 验证。

本仓 `core.hooksPath` 使用 `.githooks`。提交时先检查 .env 文件、参考快照保护和暂存区空白错误。仅修改 docs 或 .scratch 下的 Markdown、根目录 README.md、AGENTS.md 和 docs/Optisensus.html 时跳过源码检查。其他提交按暂存区内容构造独立快照，运行全部代码检查，不自动暂存或格式化。首次启用若发现已有钩子会停止并保留原配置。在当前仓库撤销本次安装可用 `git config --local --unset core.hooksPath`。

## 推送与 CI

GitLab 是日常开发仓库（`origin`），GitHub 是按需更新的公开副本（`github`）。两端使用同一条提交历史。真实地址和凭据放在本地 `.env` 或部署环境变量中。提交检查会拒绝纳入 `.env` 和 `.env.*` 文件。

- 日常在跟踪 `origin/main` 的 `main` 上运行 `git push`，只推送到 GitLab。
- 需要更新公开副本时，运行 `git fetch github`，用 `git log --oneline github/main..main` 和 `git log -p github/main..main` 核对所有待公开提交。确认后运行 `git push github main`，一次同步积累的提交，保留原提交号。
- GitLab 执行 CI，GitHub 仓库没有 Actions 工作流。推送成功后，在 GitLab 的流水线页面按提交号查看检查结果。

### GitLab Runner

分支推送和合并请求共用 `verify` 任务。GitLab 按 `optisensus-docker` 标签派给本项目专用的 Docker Runner。Runner 常驻 Mac 的 `colima-optisensus` 虚拟机，登录后由 `com.optisensus.colima` 启动。机器休眠、离线或虚拟机停止时，任务会排队等待。

每次任务使用独立容器。镜像预装 Node.js、pnpm、Python、uv、Python 依赖缓存、FFmpeg、中文字体及 Playwright 对应的 Chromium。Runner 给 `/pnpm` 分配持久卷，安装时优先用本地包缓存，按锁文件重建依赖，再并行执行 `pnpm verify` 和联网的 `pnpm audit:all`，两项均须通过。GitLab 按分支和保护状态缓存 `.turbo/cache/`，锁文件或 turbo.json 变化后更换缓存键。缺少缓存时重新执行。报告、截图和契约类型声明保留 7 天。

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

## 两仓契约

中台的 `platform/contracts/mp-003/openapi.json` 为首份抽帧草案，Optisensus 只消费 `contracts/mp-003/` 下锁定的版本。`pnpm contract:compare` 默认比较相邻的 `../tc-agent-runtime/platform`，也可显式传入另一检出目录的 `platform` 路径。比对不改写任何文件。两仓单独检出时仍可用 `pnpm test:contract` 核对本地副本、固定摘要、请求、结果及异常样例。

更新时先审查提供方协议，核对版本及变动后再同步消费端 JSON 和 `pin.json`。`pnpm contract:types` 通过 Turborepo 运行独立生成工具，输出 `.cache/contracts/mp-003.d.ts`。契约生成和生成声明的 TS 7 严格检查复用本地任务缓存。契约源文件、生成工具、Node 版本或锁文件变更时重新执行。普通源码检查、测试、浏览器截图和安全审计每次执行。工具使用 TS 5 的生成 API，依赖扫描使用 TS 6，项目和生成声明均由 TS 7 检查。当前没有建设业务服务，真实鉴权、幂等、授权过期、存储与跨机调用仍需后续联调。

## 本地 Docker

本机使用独立的 Colima 配置，保留 Docker 默认上下文。首次启动与恢复使用同一命令。

```sh
colima start optisensus --runtime docker --cpus 2 --memory 4 --disk 30 --mount none --activate=false --vm-type vz
docker --context colima-optisensus version
pnpm test:containers
```

macOS 使用 `colima-optisensus`，Linux 使用本机 `default`。每次测试创建唯一 Compose 项目，禁用外部网络和端口映射，数据写入临时文件系统。结束时清理当次容器和卷。维护时确认 Runner 空闲再运行 `colima stop optisensus`。
