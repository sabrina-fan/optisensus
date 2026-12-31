# IC-MANIFEST-IMPORT · 正式画布列表回导 JSON 清单

**What to build:** 在正式画布列表选择 v3 JSON 清单，核对所选画布和媒体摘要后导入副本，打开新画布查看结果。

**Blocked by:** IC-ARCHIVE-MULTI

**Status:** ready-for-agent

**原任务归属**　IC-MANIFEST-IMPORT

**增量覆盖**　IC-001

**产品追溯**　[第三批决定](../third-increment.md) · A

**复用核对**　复用 ic.canvasPackage.importCanvasPackage 和现有清单验证。清单不包含媒体本体，保留原 ZIP 回导入口。历史工程归 B。

## 验收标准

- [ ] 用两张画布的合成清单只导入其中一张，核对节点、连线、授权媒体版本与重开结果，原画布不变。
- [ ] 无效版本、缺失媒体、摘要不符或无权引用时逐项解释，不错绑素材，不因摘要相同扩大权限。
- [ ] 取消不写入。受理结果不明先查列表或原单，重复点击不创建重复副本。回归现有 ZIP 路径。
- [ ] 按[实施验收](../third-increment.md#实施验收)附页面、共享 API、服务端与回归证据，列出复跑命令和未验范围。
