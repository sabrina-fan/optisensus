# JM-DATA · 服装、场景与带看预设发布验收

版本　Optisensus `367a2c7c`，JM-DATA 实现来自 `1dd54b36`，并继续使用 `DATA-001` 的受控发布、版本、复制和撤回机制。本轮未发现需要修改产品代码或新增行为测试的真实缺口。

复跑　执行下方“复跑命令”，再以仓库外临时目录运行 `tools.bundle_release` 对原包生成清单并核对计数。

结果　真实原包的只读清单与目录对账通过，合成环境行为验收通过。原包仅在仓库外临时目录生成并核验了清单和对象，没有写入生产发布库，没有提交原包媒体。

## 真实原包只读对账

输入为本工作树锁定的只读原包

`/Users/tongchong/Desktop/optisensus-archive/即梦自动生成工作台-Windows便携版-20261219.zip`

摘要 `f17b215dec7ed6cd204be0c851897195fac7e97cc6a4cd60be91c559535245f8`。在仓库外 `/tmp/optisensus-jm-data.M7ZTdN` 以 0700 权限运行 `tools.bundle_release`，生成批次摘要 `e39999887b4ea2ae6f108fc59b5737ceda8ff3d502814240921fcf04e590166c`。

| 核验项 | 结果 |
|---|---|
| 业务目录 SVG | 282 个引用，218 份唯一内容，64 条重复内容引用 |
| 发布清单 | 282 项，48 服装、42 场景、188 带看、4 机位 |
| 共享与登记 | 281 项共享，281 条媒体引用，217 个发布对象；1 项副驾仅登记 |
| 重复引用 | 每个共享引用保留独立记录和图像来源，摘要相同的对象复用字节 |
| 浏览器运行时图标 | `runtime/browser-packages` 7 个 SVG，扫描器按依赖排除，未进入发布清单 |
| 服装与场景目录 | 48 条服装记录，42 条场景记录，字段逐条与清单一致，34 条保留非空旧描述映射 |
| 六主题与区域 | 别墅生活 11、豪华游艇 6、豪华游船 6、产品工厂 8、海边出行 8、城市日常 8，共 47 个区域 |
| 风格与带看图 | 47 个区域各有自然、都市、暖色、经典 4 种风格，共 188 张 |
| 机位示意图 | 固定机位、手持自拍、车内侧面 3 项共享，车内副驾无可达入口，以 `unused_camera` 单独登记 |

218 份原包唯一内容与发布后的 217 个对象相差一份，差值为未发布的副驾示意图。共享引用为 281 条、217 个对象，仍保留 64 条重复内容引用，与工单数字一致。

## 目录、隐私与功能归属

带看目录复核得到 42 个可步行区域，另外 5 个固定水下或车内区域不提供跨区路线。47 个区域均有镜头目的地、服装约束和目录描述。目录包含 5 种带看服装选项、7 种产品类别及“按文案判断”自动模式、11 个默认设置字段。

便携包 `data` 下 11 个文件全部位于 `data/models`，包含模型、配置和词表文件。实际个人任务、人物库、音色库清单均为 0。JM 发布适配器只登记 `app/style_assets` 中 282 个已核对资源，不读取 `data`、浏览器会话或本地模型。

原版 `app/jimeng_brand.py` 使用 `app/jimeng_brand_edges.npy` 进行右下角品牌检查。该数组仍属于原版功能核对范围，扫描器保守标为 `review/unknown_type`，JM 发布清单不包含它，也不把它登记为用户素材。

清单中的场景与带看图片只形成 `jm-scene`、`jm-tour`、`jm-wardrobe` 和 `jm-camera`，不生成人物条目。界面明确提示示意图只供选款，不替换人物与音色。

## 行为与隔离验证

浏览器用例使用临时 PostgreSQL、仓库外 0700 合成 bundle root、合成账号和本机模型模拟器，并拦截外联。实际结果如下。

- 两名开通 JM 的员工同选公共预设，各自修改并重开后仍为各自任务内容。任务只保存描述或副本引用，不因重开重新提交、生成或扣费，模型 POST 为 0。
- 合成私人素材只出现在绑定账号目录。另一开通员工的列表、详情、下载和复制均无法取得该素材，未开通 JM 的账号得到 403。公共原件仍可被两名员工选用。
- 六个主题分别完成选择、保存带看路线、刷新重开和区域应用。撤回后重新选用返回明确下架结果，任务中的旧版本和“留存版本”仍可读取。
- 删除合成对象后，缺图在写入任务前明确失败，场景字段保持旧值，模型 POST 仍为 0。
- `bundle-http` 再次验证重复导入、并发重跑、错绑、缺件、个人直链、分别复制编辑、撤回、重启读取和历史媒体保护。

![服装与机位预设](JM-DATA/wardrobe.png)

![撤回后的留存版本](JM-DATA/history.png)

六主题实测截图：[别墅生活](JM-DATA/villa.png)、[豪华游艇](JM-DATA/yacht.png)、[豪华游船](JM-DATA/cruise.png)、[产品工厂](JM-DATA/factory.png)、[海边出行](JM-DATA/coast.png)、[城市日常](JM-DATA/city.png)。截图均来自合成夹具。

## 复跑命令

```sh
pnpm build:business
.venv/bin/python -B -m pytest -q tools/bundle_scan tools/bundle_release
OPTISENSUS_TEST_REPORTER=spec node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=120000 apps/api/test/jm-007-tour-domain.test.mts apps/web/test/jm-007-tour-model.test.mts apps/web/test/jm-007-tour-form.test.mts
OPTISENSUS_TEST_REPORTER=spec node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 apps/api/test/bundle-http.test.mts
(cd apps/web && node node_modules/@playwright/test/cli.js test -c playwright.config.mts jm-data.spec.mts --trace off)
```

结果　构建通过。Python 清点与发布测试 47 项及 47 个子例通过。JM-007 目录与带看模型 20 项通过。受控发布 API 8 项通过。JM-DATA 浏览器用例 3 项通过（59.6 秒）。临时 PostgreSQL、合成 bundle root 和本次仓库外清单目录均已清理。

## 仓库校验

`pnpm check` 通过，工作区 JS/TS 4,423 个、Python 33 个。`pnpm affected --plan` 判定需要全量验证。

`pnpm verify` 在 `pnpm run knip` 阶段停止。Knip 报告 `JM_REFERENCE_ROLES`、`CreationRankingEntry`、`PopostDub` 三个未使用导出，分别位于 `jm/reference-policy-base.ts`、`books/creation-types.ts` 和 `popost-types.ts`。当前工单没有改动这三个文件或相关功能，它们是 HEAD `367a2c7c` 上的既有基线问题。本轮未越界修改，也未放宽检查。JM-DATA 的定向验证已通过，仓库级 `pnpm verify` 仍须由对应功能负责方清理后再复验。
