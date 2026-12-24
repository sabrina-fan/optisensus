# ENG-CACHE · 【平台新增】执行节点只读缓存

**What to build:** 按摘要落盘并只读映射，验证硬链、LRU、预留和不同项目访问隔离。

**Blocked by:** MP-003、MP-009

**Status:** ready-for-agent

**原任务归属**　ENG-CACHE

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**工程依据**　[联调准备](../../../docs/to-do-list.md#两仓并行与联调准备)和[上线验证](../../../docs/to-do-list.md#上线与放量前验证)。

## 验收标准

- [ ] 同名异内容不命中，清理跳过使用中对象，盘满保留原件。
