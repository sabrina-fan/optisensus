# 离线验收入口

| 场景 | 驱动 | 证据 |
|---|---|---|
| IC-MANIFEST-IMPORT 清单回导 | 从项目列表和画布库选择 v3 清单中的一张画布，重开核对媒体版本与连线，丢回执后仅恢复原副本 | Web `ic-manifest-import.spec.mts`，API `ic-manifest-import.test.mts` |
| PL-HISTORY-IMPORT 历史工程 | IC、CY、JM 各选一个历史 ZIP，预检缺失媒体，确认后回查报告并重开，核对撤权和重复确认 | Web `history-import.spec.mts` |
| CY-BOOK-SETTINGS 图书资料 | 展开书页摘录，编辑书名、封面页、关键词和每日开关与时间，切书重开，核对双窗口冲突、只读和异常回执 | Web `cy-book-settings.test.mts` |
| IC-PROMPT-START 首页创作 | 从首页发送多行需求，核对画布与助手原文，丢回执后查原单，切号或切空间后检查迟到响应 | Web `ic-prompt-start.spec.mts` |
| IC-HYPIT-DOWNLOAD 成片下载 | 在隔离 HTTPS 站点从画布助手下载成片，核对版本、大小和摘要，过期后重新取件，取消时检查落盘次数 | Web `ic-hypit-download.spec.mts`，API `ic-013-hypit-runs-http.test.mts` |
| IC-BOARD-QUICKADD 画布新建 | 缩放平移后双击空白处，取消后再建节点，重开核对落点；只读时拒绝 | Web `ic-board-quickadd.spec.mts` |
| IC-PANORAMA-FULLSCREEN 全景查看 | 在全景节点进入沉浸查看，旋转后按 Esc 返回，撤权时清除像素 | Web `ic-003-board-panorama.spec.mts` |
| IC-ARCHIVE-MULTI 多选归档 | 项目列表与画布库按顺序选两张，导出带媒体的 ZIP 并逐张导回重开 | Web `ic-archive-multi.spec.mts` |
| IC-DELETE-SCOPE 按范围删除 | 切换选中与全部，取消、确认、核对版本冲突并重试失败项 | Web `ic-delete-scope.spec.mts` |
| IC-BOARD-CLEAR 清空画布 | 取消和确认清空，撤销恢复分组、连线和媒体，保存后重开 | Web `ic-board-clear.spec.mts` |
| CY-FOLDER-PICK 本地目录 | 连接目录，检索、预览和重扫，确认只上传拖入项目的文件 | Web `cy-folder-pick.spec.mts` |
| JM-TASK-GROUPS 日期分组 | 口播列表折叠单日和全部，重开并切换账号核对偏好 | Web `jm-task-groups-html.spec.mts`、`jm-task-groups-react.spec.mts` |
| IC-NODE-CONFIG 节点模式 | 连线生成中切换节点、模式及音色，保存重开，核对失效参考音频拒绝 | Web `ic-node-config.spec.mts` |
| IC-VIDEO-FRAMES 首尾帧 | 指定、交换和清除首尾帧，重开并核对单帧与双帧任务 | Web `ic-video-frames.spec.mts` |
| CY-PREVIEW-NAV 镜头定位 | 从图书口播镜头跳转时间线，进入全屏后用 Esc 退出，核对播放位置和焦点 | Web `cy-preview-nav.spec.mts` |
| IC-BOARD-PANELS 画布侧栏 | 切换账号并刷新，拖动侧栏，检查图片信息、快捷键、焦点与端口命中 | Web `ic-board-panels.spec.mts`、`ui-004-canvas-browser.test.mts` |
| IC-R0111 视频编辑 | 在原视频上另开编辑节点，重开后核对来源连线，普通模型拒绝派单 | Web `ic-node-video-edit.spec.mts` |
| JM-EXEC-CAPABILITY 设备能力 | 发现并绑定离线设备，撤权后查回原任务，核对取消和单次结算 | API `jm-exec-capability.test.mts` |
| CY-BATCH-QUEUE 批次队列 | 筛选制作批次，恢复失败的取消操作，重开核对已运行项 | Web `cy-batch-queue-browser.test.mts` |
| CY-BATCH-LIMIT 同时制作数量 | 分别用自动和手动上限提交，重启降额后仅补交失败项 | API `cy-batch-limit.test.mts`、Web `cy-batch-queue-browser.test.mts` |
| IC-SKILL-SELECT 画布助手 | 混选系统与个人技能，移除、换号或撤权后核对实际送单和拒绝 | Web `ic-skill-select.spec.mts` |
| CY-REVISION-LOOK 受控改片 | 从样片调整配色，核对字幕、动效、插画和原声音轨，重开撤销 | Web `cy-revision-look-browser.test.mts` |
| IC-POPOST-SCENES 文案分镜 | 确认重拆保留原稿，移动镜头后核对预览与导出帧序 | Web `ic-014-popost.spec.mts` |
| SH-LIB-FOUNDATION 历史目录 | 切换账号和工作空间，比对旧库条目、固定版本和持有数 | Web `asset-catalog.spec.mts` |
| SH-LIB-PRIVATE 个人资料库 | 保存、搜索、选用和移除，验证独立项目副本及待核拒绝 | Web `asset-catalog.spec.mts` |
| SH-MEDIA-SAVE 媒体保存 | 丢失保存回执后重试，切项目和交付类型核对生效版本 | Web `media-save.spec.mts` |
| SH-FILE-INTAKE 目录上传 | 拖入多种文件，断流续片，切号后复核授权和选中项 | Web `file-intake-linked.spec.mts` |
| IC-NODE-WORKFLOW 节点工作流 | 保存绑定后重开，撤销发布时查回原单并拒绝新预留 | Web `ic-node-workflow.spec.mts` |
| IC-NODE-WRITEBACK 节点结果恢复 | 发单后关页，重开播放已生成语音，混合失败只重试一项 | Web `ic-node-writeback.spec.mts` |
| IC-NODE-MEDIA-EDIT 媒体原位替换 | 选择项目素材原位替换，撤销、重做和重开核对版本 | Web `ic-node-media-edit.spec.mts` |
| IC-NODE-PROMPT 提示词 | 放大编辑，取消或切换节点，复制原文后撤权再试 | Web `ic-node-prompt.spec.mts` |
| SH-LIB-PUBLISH 公开与撤回 | 双窗收藏、下载，撤回后核对旧页及已签链接 | Web `asset-catalog.spec.mts` |
| IC-LIB-NODE 节点入库 | 从节点保存到个人库，删除来源后重开新画布播放 | Web `ic-lib-node.spec.mts` |
| SH-LIB-PICK 跨工作台选用 | 在画布、剪辑与口播分别选用同一版本，撤回后重开并核对用途 | Web `asset-picker.spec.mts` |
| SH-REF-ENTRY 对标资料 | 录入链接、文字和本人图像，仅公开获准摘要并验证撤回 | Web `reference-entry.spec.mts` |
| SH-REF-BATCH 批量登记 | 预览三种文件，重试失败行并核对回执和私有范围 | Web `reference-batch-linked.spec.mts` |
| SH-REF-ANALYZE 对标分析 | 以本人资料发起分析，断线后查回原单，跨工作台保存建议稿并重开 | Web `sh-ref-analyze.spec.mts` |
| IC-VIDEO-DRAFT 草稿转正 | 选择同档案的 480p 草稿转 1080p，重开核对两张原单 | Web `ic-video-draft.spec.mts` |
| IC-VIDEO-SHOTS 分镜 | 拖动镜头后重开，逐镜核对提示词、顺序和时长 | Web `ic-video-shots.spec.mts` |
| IC-VIDEO-ELEMENTS 元素 | 从商品改绑为场景，换素材、解绑并查回历史版本 | Web `ic-video-elements.spec.mts` |
| [统一验证与复验](cli.md) | pnpm verify | .cache/verify/ 下的运行记录 |
| [筛选与检查行为对照](report.md) | pnpm migration:verify | .cache/migration/report.png |
| [本地媒体代理与下载截图](player.md) | pnpm test:media 和 pnpm migration:verify | .cache/migration/player.png |
| BASE-001 从网页检查服务、断开后重试 | 依次运行 `pnpm --filter @optisensus/api test`、`pnpm --filter @optisensus/web build`、`pnpm --filter @optisensus/web test` | [模拟与双仓本机验收](../../../../.scratch/delivery/evidence/BASE-001.md)，单仓测试仅使用中台替身 |
| DATA-001 随包资料 | 平台管理员预检和撤回，成员在工作台查找、预览、复制、改名和重开。未开通者与他人直链均拒绝 | Web `bundle-admin.spec.mts`、`bundle-publish.spec.mts`，API `bundle-http.test.mts` 与 [清点及证据](../../../../.scratch/delivery/evidence/DATA-001.md) |
| IC-DATA 画布与教程 | 画布库 → 随包创作资料 → 查找对应画布 → 复制、改名与导出。文案与图文选择目标项目，进入原编辑器。核对撤回及缺件 | Web `ic-data.spec.mts`，Python `test_ic.py` |
| CY-DATA 图鉴与声音 | 动画、图书或图鉴 → 随包风格、随包声音 → 预览与另存 → 进入本项目混音 → 保存修订并回访。确认禁用后拒读 | Web `cy-data.spec.mts`，API `cy-data.test.mts`，Python `test_cy.py` |
| JM-DATA 口播与带看 | 即梦项目 → 打开预设库 → 选用并留存 → 保存草稿 → 均衡分段 → 设为本段区域 → 保存路线并重开。核对六主题、旧版本及个人隔离 | Web `jm-data.spec.mts`，Python `test_jm.py` |
| CY-007 取帧基线 | `pnpm exec vitest run tools/dev/frame-` 单仓合成验证，双仓执行 `node tools/dev/frame-baseline-verify.mts --provider-platform ../tc-agent-runtime/platform` | `.cache/frame-baseline/report.md` 与 `report.json`，仅离线核验 |
| JM-005、JM-013 语速与语音复核 | 在口播任务中断后刷新、切换账号、重新登录，找回原单。分析明确失败后只补交分析 | `apps/web/test/qa-spjm-resume.spec.mts` 与 `apps/api/test/qa-spjm-recovery-http.test.mts` 核对按钮、版本、预留与单次结算。截图在 `.cache/qa51/` |
| CY-011 图书工作室选题 | 选书、手动登记或导入、预览确认、重开并选稿 | Web `cy-011-book-reference-browser.test.mts`，API `qa-booktext-references.test.mts`，核对去重、跨书隔离、人工来源及最近十条 |
| CY-011 同轮调研选稿 | 打开已有调研记录的书，在 AI 按书页扩写中选择本书轮次。响应丢失后刷新同一标签页，重试原请求。选稿重开核对引用 | Web `cy-011-research.spec.mts`，验证跨轮、跨书、撤权和重复请求。使用临时库预置的历史记录，不含采集 |
| JM-006、JM-012 当前首段尾帧 | 在复核片段中换首段，选择「绑定当前首段并提取尾帧」，再检查第二段重做预览 | Web `qa-jm-tail-current.test.mts`，需已构建的本地中台和 `OPTISENSUS_RUNTIME_ROOT`。覆盖上传过期、同摘要换版、连点、切任务及撤权 |
| MP-006-R 实时转写接口 | 以测试客户端直连本地中台，断开并续传重复片，查终稿、未确认区间与用量 | API `qa-realtime-pair.test.mts`，需已构建的本地中台和 `OPTISENSUS_RUNTIME_ROOT`。语音供应商用本机替身，未覆盖业务网页麦克风 |
| CY-001-B 停顿剪辑 | 关闭再开启复用分析，点重新分析后取消、失败、确认 | Web `cy-001-b-editor-browser.test.mts`，核对旧勾选与导出 |
| IC-001-B、IC-014 | 窄屏导入画布并重命名，场景编排生成预览和成片 | Web `qa-business-visual.spec.mts`、`ic-014-popost.spec.mts`、`popost-model.test.mts`，检查控件边界及按原单恢复 |
| IC-010 画布助手 | 从「打开画布项目」进入画布，打开助手侧栏，检查授权范围、刷新与撤权。显式选择自动回退，核对费用提示和同条件续轮复用。检查设置没有验收页链接，再访问 `/ic-010/assistant-lab` 直链，核对保存与费用提示、返回所选工作空间 | 入口用 `ui-ic-navigation.spec.mts`，正式画布用 `ic-010-board-mcp.spec.mts`，验收页用 `ic-010-assistant.spec.mts`，另跑 `ic-010-parity.spec.mts` 与 API `canvas-assistant-policy.test.mts`。见[入口核验](../../../../.scratch/delivery/evidence/QA-UX.md) |
| SH-005 工作流预算 | 本台管理员打开成员管理中的「工作流预算与定价」，为运行成员开通费用和时长账户，逐任务发布定价。成员回到原工作流，仅恢复未完成步骤 | Web `sh-workflow-budget.spec.mts`，API `tasks-usage-ledger-http.test.mts`，检查降权、迟到响应和并发开户不覆盖已有额度 |
| SH-ROLES 四角色 | 从平台权限管理预览迁移并确认，在工作台成员管理核对权限。用同一账号跨台创作、配置、只读查单，降级后重试 | Web `sh-roles.spec.mts`、`sh-roles-mapping.spec.mts`，API `sh-roles-http.test.mts`、`sh-roles-config-http.test.mts`，数据库 `sh-roles.test.mts`，核对[迁移与账本](../../../../.scratch/delivery/evidence/SH-ROLES.md) |
| CY-012、CY-015 图书计费 | 批量自由创作核价后确认，换价或撤权拒绝新单，待核保留预留，重放确认不重扣 | API `book-creation-billing-http.test.mts`，分别验证旧协议、待核和已确认实扣 |
| IC-013 Hypit | 从项目进入工作台，采样、编排、预览、导出及重开 | Web `ic-013-hypit.spec.mts`，API `hypit-production.test.mts`，核对 [IC-013 证据](../../../../.scratch/delivery/evidence/IC-013.md) |
| JM-004 口播转写 | 百炼提示合计 400 码点通过，超限原文保留且不下单 | Web `qa-ai-transcription.spec.mts`，API `qa-ai-file-asr.test.mts` |
| JM-010、JM-013 片段复核 | 查看指定片段，换片、复核、确认、重开 | Web `jm-010-generation.spec.mts`、`jm-013-segment-review.spec.mts`，API `jm-segment-review-http.test.mts` |
| IC-001、002、005、010 | 新建空白画布 → 双击编辑 → 连线撤销 → 导演台加载时键盘循环 → 仅授权选中节点并撤销 | Web `ui-004-create.spec.mts`、`ui-004-close.spec.mts`、`ui-004-director.spec.mts`、`ic-010-board-mcp.spec.mts` |
| IC-011 个人素材 | 插入素材并重开，换条目或写入人重放须拒绝，丢租后检查画布和补偿 | API `personal-assets-http.test.mts` |
| UI-001 项目交付日期 | CY 工作台 → 进入剪辑 → 作品交付归档。核对所选项目和空间，展开后填写归档日期。桌面、平板和窄屏分别验证浅深主题 | Web `ui-001-visual.spec.mts` 的「设置交付日期」及 `delivery.spec.mts` |
| CY-016 成片交付 | 回看旧修订，选择「基于此版编辑」。核对放弃和另存后原草稿均可取回、并发冲突保留输入、只读不可写。选择 720p 或 1080p，分别下载成片、字幕、ZIP 与工程 JSON。图书另走出片历史 | Web `editor-copy.spec.mts`、`ui-005-editor-export.spec.mts`、`cy-016-film-download.spec.mts` |
| MP-CNY 与 MP-COST | 三台账户核对预留、释放和旧币种，换价后拒绝新单，按原单查看计算值与确认实扣 | API `qa-cny-runtime.test.mts`、`qa-model-cost-runtime.test.mts`，Web `mp-cny-display.spec.mts`，须指定已构建的本地中台 |
| JM-009 预计与实扣 | 同版待核显示原报价，保持禁交。查原单后核对预算与积分分别记账 | Web `ui-006-jm.spec.mts`、`jm-009-credit-budget.spec.mts`，API `qa-jmbill-receipt.test.mts` |
| JM-CNY 即梦预算 | 以元设限，预留后重开，从原单查到实扣。另查网页积分 | Web `jm-cny.spec.mts`，API `jm-009-budget-http.test.mts`、`qa-jm-cny-runtime.test.mts`，核对[双仓账本和实图](../../../../.scratch/delivery/evidence/JM-CNY.md) |
| MP-COST 价格变更 | 用原单核对计算金额与实扣，旧价发起新单应提示重核且无派单 | API `qa-model-cost-runtime.test.mts`，准备本机双仓服务构建，设置 `OPTISENSUS_RUNTIME_ROOT` |
| ENG-COS 分片续传 | `pnpm --filter @optisensus/api test:cos` | [本机模拟](../../../../.scratch/delivery/evidence/ENG-COS.md)，真实桶另验 |

表内文件名分别位于 `apps/web/test/` 和 `apps/api/test/`。先运行 `pnpm test:registry` 检查登记，再按对应包的测试脚本运行。会覆盖历史截图的套件用隔离副本复验。业务清单见 [待办](../../../../docs/to-do-list.md)。
