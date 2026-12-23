# Optisensus

三个独立 Web 工作台一次完整交付。Optisensus 和 `tc-agent-runtime` 并行开发，完整保留 66 个功能编号和 12 项后端能力。候选项由项目负责人确认是否纳入，已确认范围全部验收通过后统一发布。共用操作由中台执行，工作台专属能力留在业务仓。抽帧、隔离和单模板出片仅用于联调。完整放行条件见[第 13 章](docs/Optisensus.html#s13)。Langfuse 仅用于 Agent 评测，普通日志、运行监控与用量记录独立保存。当前仓库保存设计、任务与开发参考源码，Web 平台仍在规划阶段。

业务源码继续使用 TypeScript。根目录 [tsconfig.json](tsconfig.json) 已启用 `strict` 和全部 8 个额外选项。安装依赖后运行 `pnpm typecheck`，使用 TS 7.0.2 增量检查，不生成 JS。当前覆盖 `type-tests/` 和 `devices/media/` 下的 TypeScript，排除 `references/` 原始快照。中台新增代码和现有 SCRM 的范围见[第 14 章](docs/Optisensus.html#s14)。

## 纯 Web 工作台与服务端执行

员工使用 Windows 或 macOS 浏览器，无需安装客户端、浏览器扩展或本地模型。网页负责编辑、授权选材、上传、预览和下载。素材进入 COS 后由 Linux 服务端处理，关闭网页不影响已受理且输入齐备的任务。代码仓库中的本地开发工具不随产品分发。

[第 7 章](docs/Optisensus.html#s07)明确固定工作流直接调用 API。即梦工作台由业务后端编排 Seedance 视频生成，无需个人即梦账号、网页自动化或专用 Agent。动态工具选择和多轮创作才使用 Agent。[第 12 章](docs/Optisensus.html#s12)列出 14 项原版能力的去向，标记真人参考、后台目录扫描与自动落盘的差异。CY·Studio 暂不开发微信视频号、抖音、腾讯妙思的图书对标查找，保留图书剪辑、一键出片和用户提供的参考片分析。待确认项见[开发待办](docs/to-do-list.md)。

**可选增强**　设备跑分与电池调度不纳入纯 Web 交付。跨平台字体管理和增量渲染仍为可选。服务端保留并发上限、资源检查、取消、模板字体检查和整片重渲染。

**模型接入范围**　原项目方确认实际使用的流程未启用 Codex 和 ComfyUI。新平台不交付这两个客户端连接、个人 Codex Skills 导入或 ComfyUI 桥接。保留画布助手、图片与视频工作流、CY 自由创作和多轮改片。独立 MCP 仅保留获准的服务端连接，不要求用户运行本地桥接程序。旧版源码与格式测试只供对照。

## 本地视频预览工具

以下仅供开发和离线对照。直接打开 [本地预览页](devices/media/player.html)，点「选择视频」即可在浏览器内播放本机支持的文件、拖动取帧和保存 PNG。仅保留最近六张截图。无需启动服务，页面不上传视频。

大文件可用下面的命令生成低分辨率代理。需 Node.js 26 和带 libx264、AAC、scale reset_sar 的 FFmpeg，集成测试还需 FFprobe。已在 macOS、Node 26.14、FFmpeg 9.1 验证。

```sh
node devices/media/preview.mts "/path/to/video.mp4"
```

打开输出的 file URL 预览。浏览器如限制本地文件截图，点「选择视频」手选同目录的 preview.mp4 或原片。代理最大 1280 × 720，保留首条音轨（如有），只用于预览，正式导出仍需原片。

工具在当前系统用户的 `~/.optisensus/preview-v1/` 保存明文代理、预览页和校验清单。仅处理本人可信素材，不要在多人共用的系统账号处理敏感文件。按内容摘要复用，不存原始路径。每次成功运行时清理超过 30 天未使用的有效条目，超出 4 GiB 时优先淘汰最久未用的条目，跳过本次结果和异常目录。浏览器打开页面不会刷新使用时间。单次编码限时一小时，空间不足时停止。运行 `pnpm test:media` 验证代理和缓存。

## 重写前的行为测试

每次迁移一个可验收的行为。先记录原版特征与黄金样本，再按确认的规格逐条测试和实现。见[迁移验收](docs/Optisensus.html#s13)、[测试方法](docs/Optisensus.html#s14)、[工单模板](docs/to-do-list.md#工单验收模板)和[命令说明](tools/migration/README.md)。日常检查通过不能代替新版功能验收。

## 项目入口

| 目录或文档 | 用途 |
|---|---|
| [架构文档](docs/Optisensus.md) · [离线阅读版](docs/Optisensus.html) | 18 章架构方案、三个工作台、[两仓联调](docs/Optisensus.html#s17)与[跨仓验收](docs/Optisensus.html#s18) |
| [开发待办](docs/to-do-list.md) · [功能清单](docs/features.csv) | 任务范围、功能编号与验收要求 |
| [版本与差异核查](docs/baseline/VERSION-CHECK.md) | 整理前的版本、测试记录、原包摘要与定制版差异 |
| [无限画布 · 公开源码](references/InfiniteCanvas/upstream/) | [公开项目](https://github.com/tigerowo/infinite-canvas/tree/7db82413a275773e621d3dffc614894e7a1a6b20) 的 7db8241 快照，含上游 LICENSE |
| [无限画布 · 定制部分](references/InfiniteCanvas/portable/) | Electron、Agent、Popost、Hypit、深度算法和 Web 入口参考 |
| [CY·Studio](references/CY-Studio/) | 1.3.0 的剪辑、图书、渲染模板、技能代码和桌面启动器参考 |
| [即梦自动生成工作台](references/即梦自动生成工作台/) | 20261219 版的页面、自动化及任务逻辑 |

`references/` 按来源隔离。各自的配置、开发说明和许可证适用于对应来源。未确认授权的代码与素材不应对外分发。新业务代码按架构文档另建，不直接在快照中开发。

## 源码保留与核对

无限画布公开版和定制版分别保留。公开版 7db8241 缺少定制版的四个页面、三组 API 和本地渲染脚本，Agent 入口也有修改。只有确认公开版覆盖全部定制功能并完成对照验收，才能考虑移除独立快照。

| 来源 | 已纳入 Git 的核查范围 |
|---|---|
| 无限画布公开版 | 上游 531 个文件中保留 530 个，共享快照排除 `.env.example`，其余文件与 7db8241 一致 |
| 无限画布定制版 | 3,301 个文件，包括深度捕捉、视频复刻、Electron、Hypit、Popost、工程示例与 564 个 Next.js 构建文件 |
| CY·Studio | 3,141 个原包文件，包括应用、C#、模板、技能库和图片资源。另有本机补写的 Launcher.csproj |
| 即梦自动生成工作台 | 339 个原包文件，含 app 全目录、启动脚本与使用说明 |

CY-007 早期工单引用原 GitLab 提交 `b819fd7` 的 `references/` 树 `7b5ab9ad`。对应的共享快照从 `23c216b` 开始，目录树为 `13cb4e56`。两者只在下文列出的无限画布脱敏项上有差异，工单所引用的代码一致。

定制版的 [Web 构建快照](references/InfiniteCanvas/portable/web/.next/) 包含可用的页面与接口产物。原包中未发现相应的完整 TSX 工程。随包 Popost 移至 `portable/vendor/popost/`，8 个内嵌示例 ZIP 的工程文件按包名展开。保留的构建快照只用于对照，请在独立目录开发和构建。

在同级归档可用时，运行 `python3 docs/verify-sources.py`，核对原 ZIP 的 SHA-256 和公开版 Git 树，再逐文件比对工作区与 Git 索引。共享快照中，无限画布定制版的两份 Next.js 清单将三个预览字段和一个加密密钥替换为 `REDACTED`。脚本从原包推导这两份文件应有的内容，其他文件按原字节核对。加 `--restore` 仅补回缺失文件，沿用对应快照的脱敏规则。脚本的 `destination` 函数列出存档范围。

## 文档维护

在仓库根目录执行下面两条命令。第一条从 Markdown 生成 HTML 和 CSV，第二条只读检查编号、待办与文档一致性。

```sh
uv run --no-project --with markdown-it-py==4.4.0 python docs/build.py
python3 docs/check.py
```

## 本机归档与恢复

同级 `../optisensus-archive/` 位于 Git 仓库外，需独立备份。仓库内快照已排除完整运行时、模型权重、视频、通用第三方依赖及编译工具，不能直接代替 Windows 安装包。

- 归档根目录保留三个原始 ZIP、三个完整解压目录。校验原包可在归档的 `dev/` 下运行 `shasum -a 256 -c release-sha256.txt`。
- 归档 `dev/` 保留原开发副本、版本工作树、核查与重打包脚本、工具和日志。`dev/dist/` 是重打包副本。`screenshots/` 为旧版文档截图。
- 要运行旧软件，优先从对应 ZIP 解压到独立目录。要恢复原分析工作区，在空目录中按原相对路径放回三个 ZIP、三个解压目录及整个 `dev/`，避免覆盖现有工作。移动后检查 Git 工作树连接，虚拟环境若仍引用旧绝对路径需重建。
- 归档中的脚本读取归档内的副本，不会自动把当前仓库的改动打入发行包。Git 只管理本目录。日常推送到 GitLab，按需同步到 GitHub，详见[推送与 CI](tools/dev/README.md#推送与-ci)。
