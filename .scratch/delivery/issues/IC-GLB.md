# IC-GLB · 【无限画布】公司内部网站多人使用原版骨骼人偶

**What to build:** 公司内具备导演台使用权限的员工登录 Optisensus 网站，进入无限画布的三维导演台，添加角色时自动加载原版 UE 人偶。它是导演台唯一的内置人偶。多人可同时使用，各自在有权编辑的项目中调整体型、姿势、关节及机位，截图回写画布。保存后换设备登录，仍能按原样继续编辑。全程无需手动下载、选择或重新导入模型，无需安装插件或运行脚本。

**Blocked by:** IC-005

**Status:** in-progress

**负责人**　Codex t17b 独立开发，主线程集成复验。

**复用核对**　沿用 IC-005 导演台、画布鉴权和机位控制。受控原件由网站按已授权画布加载，旧工程迁移和双人独立控制按本票验收。

**写入文件**　Optisensus/apps/web/app/api/ic/director/actor/route.ts、Optisensus/apps/web/app/ic-005/director-lab/AssetPanel.tsx、Optisensus/apps/web/app/ic-005/director-lab/CanvasDirectors.tsx、Optisensus/apps/web/app/ic-005/director-lab/DirectorLab.module.css、Optisensus/apps/web/app/ic-005/director-lab/DirectorLab.tsx、Optisensus/apps/web/app/ic-005/director-lab/ObjectEditor.tsx、Optisensus/apps/web/app/ic-005/director-lab/draw-models.ts、Optisensus/apps/web/app/ic-005/director-lab/edit-object.ts、Optisensus/apps/web/app/ic-005/director-lab/fixtures.ts、Optisensus/apps/web/app/ic-005/director-lab/mannequin.ts、Optisensus/apps/web/app/ic-005/director-lab/model-loader.ts、Optisensus/apps/web/app/ic-005/director-lab/project.ts、Optisensus/apps/web/app/ic-005/director-lab/ue-controls.ts、Optisensus/apps/web/app/ic-005/director-lab/ue-loader.ts、Optisensus/apps/web/app/ic-005/director-lab/ue-poses.ts、Optisensus/apps/web/app/ic-005/director-lab/ue-rig.ts、Optisensus/apps/web/app/ic-005/director-lab/use-asset-runtime.ts、Optisensus/apps/web/app/ic-005/director-lab/use-director-lab.ts、Optisensus/apps/web/app/ic-005/director-lab/use-ue-actor.ts、Optisensus/apps/web/package.json、Optisensus/apps/web/public/ic-005/fixtures/mannequin-synth.obj、Optisensus/apps/web/public/ic-005/models/NOTICE.txt、Optisensus/apps/web/public/ic-005/models/director-mannequin-original.glb、Optisensus/apps/web/scripts/ic-005-character.mts、Optisensus/apps/web/test/ic-005-canvas-browser.test.mts、Optisensus/apps/web/test/ic-005-director-browser.test.mts、Optisensus/apps/web/test/ic-005-director-failure-browser.test.mts、Optisensus/apps/web/test/ic-005-director-gaps.test.mts、Optisensus/apps/web/test/ic-005-director.test.mts、Optisensus/apps/web/test/ic-005-models-browser.test.mts、Optisensus/apps/web/test/support/ic-005-director-lab-harness.mts、Optisensus/apps/web/test/support/ic-005-services.mts、Optisensus/apps/web/app/ic-005/director-lab/ue-migration.ts、Optisensus/apps/web/app/ic-005/director-lab/use-persistent-document.ts、Optisensus/.scratch/delivery/issues/IC-GLB.md

**原任务归属**　IC-GLB

**范围决定**　2026-12-28，用户确认已获得公司内部网站集成和多名员工共同使用原版人偶的授权。沿用 [IC-005](IC-005.md) 的导演台、机位与画布回写，使用与原版工作台相同的模型，视觉和操作效果不得退化。彻底删除自研人偶方案，仅通过 Git 历史追溯。新旧工程均不保留自研人偶选项、兼容渲染、备用副本或回退开关。不联系作者。

**模型依据**　原版 InfiniteCanvas 的 upstream 与 portable 两份资源一致，均为 William Luque 的 [UE Mannequin (Retopology)](https://sketchfab.com/3d-models/ue-mannequin-retopology-5394d9f894374a2ab7c57a21929ce4c2)。文件 `ue-mannequin-retopology.glb`，750,464 字节，SHA-256 为 `5622c6150467fb96ff70d30eb3393286131c8523feaa3b78f80515d499cb1a14`。原版只读核对，保留来源和许可信息。不得从 `references/` 复制模型或代码、运行原版或以新版重录原版预期。

**使用边界**　内部多人使用范围以用户确认的授权为依据。复用工作台和项目鉴权，网站按需向有权会话提供渲染所需资源，不限制为单一账号。禁止公开访问、独立模型下载及对外分发，原件不进入 [IC-DATA](IC-DATA.md) 员工共享素材库。先用合成骨骼模型验证流程，再用获授权的原件核验效果。

[本机复验与阻断](../evidence/IC-GLB.md)已登记。公司正式站、跨设备与同机位原版对照仍待验。

## 验收标准

- [ ] **彻底删除自研方案**　删除自研人偶的参数化建模与摆姿实现、生成脚本及命令、配套 GLB 和 OBJ 文件、资源登记、专用加载分支、界面选项和过时说明。将依赖旧实现的测试改为验证原版人偶行为，保留通用模型导入和机位回归。核查当前源码、静态目录、构建产物和运行请求，确认无自研人偶实现或资源残留，旧资源地址不再提供文件。原版加载失败时明确提示并允许重试，禁止切回自研方案。
- [x] **旧工程迁移**　用旧版内置 GLB、OBJ 和参数化姿势引用分别重开工程，仅按旧数据标识映射到原版 UE 人偶，无需加载旧模型。核对角色位置、旋转、缩放、体型、姿势、颜色、机位及节点关联。无法准确映射时明确提示差异，确认前不覆盖原工程。保存后再次打开不重复迁移、不新增角色。保留历史成图及其来源，不改用户自行导入的模型。
- [ ] **网站直接使用**　从正式画布进入导演台，核对有权员工在首次访问、刷新、清空缓存、退出重登及另一设备上均能自动加载同一版本。加载时有进度或状态提示。
- [ ] **多人使用与权限隔离**　两名有权员工用不同账号同时进入各自项目，独立调姿、切换机位、截图及重开。互不覆盖，不能读取对方无权访问的工程或成图。撤销一人的工作台权限后，该账号不能再加载，另一人继续正常使用。未登录、未开通、无权账号及持有复制链接的无权会话均被拒绝。退出或切号后不得沿用上一账号的授权或缓存绕过鉴权。
- [ ] **模型一致**　核对受控原件和实际加载文件的字节数、摘要、骨骼层级、蒙皮、默认姿态、朝向和尺度。仅为已登记版本适配大小校验，保留普通 FBX/OBJ 导入的 512 KiB 限制。不得将原件放进公开静态目录、Git、员工素材库、画布归档或日志。错版、损坏、超时及失权均明确提示，允许恢复后重试，不静默换人偶，不写入错误截图。
- [ ] **摆姿与控制**　按原版逐项登记体型、姿势预设和手动关节控制，核对默认值、方向、范围、组合与复位。覆盖站立、坐姿、跪姿、行走、抱臂及抬手，逐项核对头部、躯干、左右肩肘和膝等控制。两名角色同场时分别调姿、调色、移动、旋转和缩放，另一名角色保持不变。换机位及重开后保留各自的模型版本和编辑值。
- [ ] **同机位对照**　先锁定[原版 IC-005 取景记录](../../../docs/baseline/original-behavior.md)、已有原版实图及确认稿 `598d2f2a`。同一体型、姿势、人物变换、相机位置与朝向、视场角、画幅、光照和输出尺寸下，逐组并排留存原版与新版正面、侧面、斜侧面、全身及关节近景。核对人物轮廓、头身比、关节落点、脚底接地、遮挡、材质明暗和构图。不得新增穿模、悬浮、扭曲、破面、裁切或细节损失。记录拖动、调姿和切机位的响应与画面连续性。每组附差异和结论，缺原版依据或出现退化不得勾选。
- [ ] **成图与恢复**　核对导演视角、机位预览和实际 PNG 的人物姿势与构图。复验原版第 3 机位 1908×802 取景、单机位及多机位回写、节点连线、来源、下载和工程重开。仅保存恢复所需的模型版本、角色与机位参数及用户主动写回的成图。
- [ ] **交付证据**　分报合成自动化、公司内部网站多人实测和原版对照，保留版本、首败、复测、权限反例与实图。附自研方案清除检查、旧工程迁移、实际加载版本及换设备重开结果。自研方案有残留、原版效果未达标或多人隔离未验证时不得签收，向 [QA-FINAL](QA-FINAL.md) 明示阻断。
