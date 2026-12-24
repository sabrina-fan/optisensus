# ENG-EVAL · 【平台新增】按批次评测 Agent

**What to build:** 默认关闭，仅显式选定的脱敏样例、工具证据和评分进入现有 Langfuse。

**Blocked by:** IC-010

**Status:** ready-for-agent

**原任务归属**　ENG-EVAL

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**工程依据**　[联调准备](../../../docs/to-do-list.md#两仓并行与联调准备)和[上线验证](../../../docs/to-do-list.md#上线与放量前验证)。

## 验收标准

- [ ] 普通调用和用量零导出，评测离线可幂等补传，不重跑模型和扣费。
