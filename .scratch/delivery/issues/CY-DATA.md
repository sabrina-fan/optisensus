# CY-DATA · 【CY·Studio】发布风格图鉴、模板与声音资源

**What to build:** 员工在代码动画和图书剪辑中检索获准的随包风格、试听声音并应用到自己的项目。复用 [图鉴](CY-009.md) 和 [声音能力](CY-014.md)。

**Blocked by:** DATA-001、CY-009、CY-014

**Status:** done

**验收证据**　evidence/CY-DATA.md

**人工验收**　未完成，见[人工验收清单](../human-acceptance.md#cy-data)。

**负责人**　Codex Astra 独立线程

**复用核对**　已核对 DATA-001 的随包默认归属、媒体授权与撤回能力，CY-009 的图鉴模板与参考限制，CY-014 的声音与混音链路，以及 `32cbf97a` 已提交的目录适配、浏览器流程和测试。本次补原包核验与 5 个基础 HUB 元数据保真，确认来源附件的扫描候选标签不能直接作为发布门禁，不重复实现图鉴或声音能力。

**写入文件**　Optisensus/tools/bundle_release/cy.py、Optisensus/tools/bundle_release/test_cy.py、Optisensus/tools/bundle_release/cy_sounds.py、Optisensus/tools/bundle_release/test_cy_sounds.py、Optisensus/.scratch/delivery/issues/CY-DATA.md、Optisensus/.scratch/delivery/evidence/CY-DATA.md、Optisensus/.scratch/delivery/evidence/CY-DATA/ 下 5 张合成浏览器截图

**原任务归属**　CY-DATA

**执行范围**　Optisensus · [工单规则](../guide.md) · [原版基线](../../../docs/baseline/original-behavior.md)

**锁版复核**　[查看 c80d5e44 判定与原始记录](../evidence/CY-DATA.md#close-1228)

## 验收标准

- [x] 按 [归属规则](DATA-001.md) 从原包风格目录的 10 组 1,390 条记录出发，合并原版 planner 中 5 个基础风格和 StyleDirections 的 12 个排版方向，按 17 个独立 HUB 标识核对[原版界面](../../../docs/baseline/original-behavior.md)共 1,407 项。LibraryStyles 中 188 个适配标识和 11 个片段特效标识均已在目录内，只补实现关联、时长和适用范围，不重复建条目。
- [x] 补齐 prompts、hyperframes、code、juzu 四类共 803 条，保留 reference、engine 类型和最长 524 字的说明，按原版映射封面来源。区分封面、动效样片、可用参考、可编辑模板和说明文件。校验原包风格库 575 个 MP4 文件的用途及引用，禁止把全部样片标为可套用模板。核对真实授权封面和样片，停用或无权时直链也拒绝。JUZU 目录型来源逐件核对，15 条 LOCAL 说明仅映射到已核准的包内说明文件。脚本和 TSX 仅静态核对。
- [x] 业务声音共 63 个 WAV 和 8 个 MP3。全包另有运行时提示音 beep.wav，排除。分开核对 library 的 57 个 WAV 与索引的 53 条记录、samples 的 6 个 WAV 和 7 个 MP3，以及独立的 cat-walk.mp3。查明每份文件的用途、来源、署名及可用范围，不将索引外文件直接丢弃或自动开放。单列索引外 4 个 WAV、samples 的署名、仅列在文档的缺件和 cat-walk 的 Mixkit 授权差异，不能冒充已准许的 CC0。未获准的文件不得播放、下载或渲染。
- [x] 两位用户分别检索同一风格、预览、套用、替换配乐并重开工程，原始模板及另一人的作品不变。模板升级保留既有工程引用。
- [x] 分享包没有用户 jobs，自动选镜目录仅有说明。保留原分类结构和使用说明，不生成虚构任务或导入本机绝对路径。随包图书、配稿、成片及自建风格按公共规则处理，私人素材单独隔离。复测重复导入、损坏样片及禁用后的访问。

**本地结果（2026-12-27）**　锁定原包生成清单 `ba8021ef2035a3693a41aa2bb053f7ec81722d0d03b57fb29f441c51c3ebc864`。发布清单为可发布 1,468、待审 11、排除 0、个人 0。11 个未核清声音均无 payload 和媒体；5 个来源说明文本候选命中经原文核对为否定句、界面词或创意示例，未错误下架对应可用风格。

**全仓门禁备注**　`pnpm check`、业务构建、全量 Python、CY-DATA API 与浏览器用例通过。`pnpm verify` 在三个未改动基线文件的既有 `knip` 未使用导出上失败，`pnpm test` 另有 `uv run pytest` 模块路径入口和既有预算结构断言失败。上述失败不属于本工单改动，未修改基线文件或放宽旧预期。

**本次交付范围（2026-12-28）**　负责人明确排除原包中待审的 11 个声音文件。重扫确认 1,468 项共享候选保持不变，其中声音 60 项。排除 11 项，待审 0 项，个人 0 项。清单保留排除原因，禁止将这些声音用于试听、下载或渲染。[原包核验与清单摘要](../evidence/CY-DATA.md#cy-omit-11)

**发布阶段**　已通过本机与独立验收库的[逐项清单和实页验证](../evidence/CY-DATA.md#两套持久库发布)。用户已授权两边通过后在锁版时发布到公司内部正式环境。尚待正式发布和员工复验，11 项声音不纳入交付。
