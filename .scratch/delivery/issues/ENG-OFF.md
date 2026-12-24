# ENG-OFF · 【平台新增】中台中断时保存草稿

**What to build:** 断开中台后保存文字和已持有引用，浏览历史，恢复后重放 Outbox 并重新授权。

**Blocked by:** BASE-006、SH-001

**Status:** ready-for-agent

**原任务归属**　ENG-OFF

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**工程依据**　[联调准备](../../../docs/to-do-list.md#两仓并行与联调准备)和[上线验证](../../../docs/to-do-list.md#上线与放量前验证)。

## 验收标准

- [ ] 授权过期暂停播放和下载，未确认引用不发布，恢复不重复登记。
