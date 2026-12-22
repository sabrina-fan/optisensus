# 本机口播风格图鉴

打开 [风格图鉴](../assets/style-library/index.html) 浏览封面与已有预览。制作时按需查 [目录 JSON](../assets/style-library/catalog.json) 的条目，优先用用户给的完整编号。`kind` 区分 `style`（整片风格）、`effect`（单段动效）、`reference`（风格参考）和 `engine`（动画工具）。`source`、`guide`、`poster`、`preview` 指向本机资料，缺少某个字段时省略。目录跨库允许相近案例，条目数不是独立整片模板数。

## 如何落地

- 有对标片时，先拆用户指定时段的构图、人物占比和镜头动作，再分别找最接近的整片风格与单段动效。无对标时，用同一段口播素材做不同构图和运动方式的候选，数量按用户要求，未指定时 2–3 个。固定参考库编号，同时注明你如何改成这条片子的布局。
- 中文词可搜「运镜」「对比」「资料」「流程」「数据」「拼贴」等。已选编号优先，找不到精确名称时用用途择近。在新项目记下风格编号、用到的动效编号以及参考段。图库封面是已有案例，截图确认阶段需用用户本次素材另行渲染。
- 从允许使用的来源只选当前需要的代码和资源，保留来源和许可。确认文件存在、查看依赖和画幅，再先拿一段实拍做最小渲染。Remotion、HTML/GSAP、Canvas、Manim 各按对应运行环境使用。跨引擎时在工作目录做一小段改写或渲染后合成，沿原片时间线对齐。
- 目录、样片、提示词和引用代码用于参考。仅在核对来源、运行方式和用户授权后执行代码或连接服务。按本机图鉴路径访问即可，迁移机器或移动源库后须重新定位路径。库内的账号、素材和渲染授权以当前项目为准。

PowerShell 可只读出命中的条目。`source` 和 `guide` 若为相对路径，则从 `catalog.json` 所在目录解析。

```powershell
$catalog = Join-Path $env:USERPROFILE '.codex/skills/talking-head-shotcraft/assets/style-library/catalog.json'
$styles = Get-Content -LiteralPath $catalog -Raw -Encoding UTF8 | ConvertFrom-Json
$styles.entries | Where-Object id -eq 'LOCAL-ROUTE'
```

## 常用项目方案

- `LOCAL-ROUTE` 路线图连续运镜。人物全屏起步，拉远进入纸面网格上的胶片小窗，镜头沿同一画布横移到下一重点，最后小窗扩大接回全屏。运镜时保持同一条视频和原声连续播放，按重音设横移与落点，沿线推进。回镜前先让路线文字退场，安定后进入人物标题。`assets/style-library/route-reference.tsx` 保留已渲染过的实现，可用来改写。实际应用时替换项目标题、内容、素材和时间参数，由现有管线提供 `data.json`。
- `LOCAL-ARCHIVE` 档案纸面。用翻页标签、日期、编号与真实截图呈现年度复盘，标题默认跟随本次项目。连续跟拍段保持一张大画布，逐站推近并留读数时间。线条连接处使用共享路径和端点。
- `LOCAL-EVIDENCE` 点击展开资料。总览卡先停稳，再模拟点击打开真实详情截图。讲到总和时聚焦表格原位置，加高亮并维持读数时间。声音以当前项目确认的设计为准。
- `LOCAL-COMPARE` 原片／处理后双窗。两窗用同一比较口径、同屏播放。转为成绩表时用对应编号把视频和消耗、转化数、转化成本一一对齐。原声保留主说话轨，比较视频和数据由用户提供。

## 来源入口

| 库 | 调用方式 |
|---|---|
| 341 风格提示词 | 先查 `PROMPTS-…` 的图、原提示词与目录里的许可。适合视觉提案和借鉴分镜。 |
| 86＋2 风格库 | `OPUS-…`。卡片链接现有样片和参考。Futurepedia 原文件遵循原版权；扩展卡按各自来源。 |
| Hat9 Motion | `HAT9-…` 是整片样式，`HAT9-FX-…` 是单段效果。使用对应样式代码、效果说明和 `video.json` 结构。 |
| Video Shotcraft | `SHOTCRAFT-…` 指向本机 `D:/动画/2` 的 TSX 及说明，含旧工程兼容条目。同项目其他安装副本可作为备用。 |
| Motion Showreel | `SHOWREEL-…` 指向各风格的设计规则，含材质、颜色、镜头和运动。按新文案重新设计节拍。 |
| 中文动画工作包 | `STUDIO-…` 指向本地中文样张和来源，含版式、知识案例和精选示例。 |
| HyperFrames | `HYPERFRAMES-…` 指向已部署源码中的组件清单，按 `registry-item.json` 的 `files` 定位 HTML；选定后再确认依赖与本机可渲染性。 |
| D 盘代码动画库 | `CODE-…` 链接 Motion Canvas、Manim、Three.js、p5.js、Anime.js 的本机示例与短片。 |
| Juzu | 从 `JUZU-study-set` 找横屏书房场景源码和布景说明；单独取景时沿用本 Skill 的审批节奏。 |
