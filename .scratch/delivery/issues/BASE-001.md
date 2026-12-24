# BASE-001 · 两仓独立构建、启动与回退

**What to build:** 只建独立进程、就绪检查和构建回退。数据库归 BASE-002，跨仓测试启停归 BASE-008。

**Blocked by:** 无

**Status:** done

**验收证据**　evidence/BASE-001.md

**原任务归属**　BASE-001、ENG-REL

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**工程依据**　[联调准备](../../../docs/to-do-list.md#两仓并行与联调准备)和[上线验证](../../../docs/to-do-list.md#上线与放量前验证)。

## 验收标准

- [x] [BASE-001](../../foundation/issues/01-services.md)　从 Next.js 页面经 NestJS + Fastify 访问独立中台，能辨认服务中断。逐条核对链接内原验收标准。
- [x] **ENG-REL**　核对锁文件、TS7、模块边界、生产构建和 Linux 媒体镜像，验证 API 与 Worker 分开启停。
- [x] 核对 FFmpeg、FFprobe、盘和网络权限，不跨仓消费队列，SCRM 不受影响。
