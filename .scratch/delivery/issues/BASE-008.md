# BASE-008 · 可重复的测试环境与联调命令

**What to build:** 接入已有测试夹具与统一命令。仅本机模拟。远程适配、真实网络与限定测试桶归 ENG-ENV。

**Blocked by:** BASE-007

**Status:** ready-for-agent

**原任务归属**　BASE-008、ENG-CLI

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**工程依据**　[联调准备](../../../docs/to-do-list.md#两仓并行与联调准备)和[上线验证](../../../docs/to-do-list.md#上线与放量前验证)。

## 验收标准

- [ ] [BASE-008](../../foundation/issues/08-fixtures.md)　从空环境一键准备本地合成数据，重跑并只清理本次运行。逐条核对链接内原验收标准。
- [ ] **ENG-CLI**　复用 `pnpm run doctor` 和 `pnpm test:contract`，新增 `test:integration` 脚本，核对服务版本、就绪、授权与测试存储，模拟供应商跑通本机样片。
- [ ] 误指生产环境立即拒绝，缺依赖报告检查项，按 testRunId 清理两次。
