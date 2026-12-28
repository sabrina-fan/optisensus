# ENG-COS · 【平台新增】腾讯云 COS 适配与双仓隔离联调

**What to build:** 三个工作台通过现有 MP-002 接口上传、预览、取回与删除素材。中台负责真实 COS 存储和短时授权，业务仓保留素材归属、使用权限和版本引用。复用 BASE-005 的模拟器及现有客户端，不重复开发素材库。

**Blocked by:** BASE-005、ENG-ENV

**Status:** in-progress

**原任务归属**　ENG-COS

**负责人**　双仓整合主线程（Codex）

**复用核对**　沿用 BASE-005 的 MP-002 接口、签发与读取授权、分片、引用保护和本地模拟器。存储位置及凭据解析仅在中台执行。

**写入文件**　Optisensus/.scratch/delivery/issues/ENG-COS.md、Optisensus/.scratch/delivery/evidence/ENG-COS.md、tc-agent-runtime/platform/api/src/storage/archive.ts、tc-agent-runtime/platform/api/src/storage/cleanup.ts、tc-agent-runtime/platform/api/src/storage/complete-upload.ts、tc-agent-runtime/platform/api/src/storage/config.ts、tc-agent-runtime/platform/api/src/storage/cos-config.test.ts、tc-agent-runtime/platform/api/src/storage/cos-config.ts、tc-agent-runtime/platform/api/src/storage/cos-http.test.ts、tc-agent-runtime/platform/api/src/storage/cos-http.ts、tc-agent-runtime/platform/api/src/storage/cos-signature.ts、tc-agent-runtime/platform/api/src/storage/cos-store.test.ts、tc-agent-runtime/platform/api/src/storage/media-read.ts、tc-agent-runtime/platform/api/src/storage/publication.ts、tc-agent-runtime/platform/api/src/storage/read-grants.ts、tc-agent-runtime/platform/api/src/storage/repository.ts、tc-agent-runtime/platform/api/src/storage/runtime.ts、tc-agent-runtime/platform/api/src/storage/storage-objects.ts、tc-agent-runtime/platform/api/src/storage/writes.ts、tc-agent-runtime/platform/api/test-support/cos-loopback.ts、tc-agent-runtime/platform/api/test-support/memory-storage-repository.ts、tc-agent-runtime/platform/database/src/storage-repository.ts、tc-agent-runtime/platform/deploy/cos.md、tc-agent-runtime/platform/deploy/platform-cos.env.example、Optisensus/.scratch/delivery/evidence/ENG-COS.png、Optisensus/apps/api/test/eng-cos-http.test.mts、tc-agent-runtime/platform/api/test-support/cos-server.ts、tc-agent-runtime/platform/api/test-support/cos-verifier.ts

**验收证据**　evidence/ENG-COS.md

**执行范围**　双仓 · [范围决定](../../../docs/to-do-list.md#已确认范围与待定事项) · [执行规则](../guide.md)

**准备情况**　[本机确定性收口](../evidence/ENG-COS.md)通过。显式 COS 驱动、环境/租户/工作台/运行前缀隔离、分片续传、临期续签、下载与 Range、撤权、引用保护、只读回退、过期分片清理和逐对象零残留由本机模拟桶覆盖。已按要求核对并修正三处真实配置的位置，Optisensus 最终对象目录固定为 `recordings/optisensus/`。本线程的只读探针与主线程的隔离写入探针确认固定 COS 域名和签名可用，两个前缀均能 PUT/HEAD/GET 并校验字节，Range 返回 206；但版本控制状态、CORS 和 ACL 查询为 403，逐对象 DELETE 也被拒绝，早期留下两个登记对象，另有一个跨域签名对照文件获准留存。负责人已确认后续隔离测试不要求删除成功，每次仍使用唯一运行子目录并登记对象，不让 `DeleteObject` 403 本身阻断其余权限验证；完整业务链路仍因版本控制与 CORS 查询权限不足而阻断签收。

**回退补验**　模拟桶写入成功但回执丢失时，分片上传和受控写入在只读回退期间均返回可重试 503。恢复原驱动后只登记一次。待登记归档和删除待办也已验证跨前缀保护及恢复清理。真实 COS 的版本控制、CORS 查询、删除权限与原生直传仍阻断完整验收。

**直传复验**　业务 `9322ea2f` 与中台 `ea9f773e`，MP-002 0.2.0。本机 Chromium 三台直传和兼容路径 11/11。真实桶 60 秒临时授权申请成功，两个本机来源的原生预检均为 403。按[隔离目录清单](../evidence/ENG-COS.md)保留三个对象，未调整厂商权限。

**2026-12-28 独立验收**　[三台真实代理留存](../evidence/ENG-COS.md#三台真实代理留存)首批通过，未增加桶权限。另验 [IC 片间恢复](../evidence/ENG-COS.md#真实代理分片续传)，两批共留存四件合成样本。原生直传、完整回退与物理回收仍未签收。

**2026-12-28 直传复验**　[三台真实浏览器直传](../evidence/ENG-COS.md#三台正式浏览器直传)及[运行实例回退](../evidence/ENG-COS.md#直传实例回退)通过。CY 已在首片后刷新同单续传。旧代理留存四件与本批分开。未授权物理删除，四个分片仍有待办。

**2026-12-28 续传补验**　[IC、JM](../evidence/ENG-COS.md#ic-和-jm-真实同单续传)与 CY 均实测刷新重选后只补尾片。两批云端有五个版本和八个待清理分片，八项持有已释放。保留换片后旧引用、完整远端预览和物理回收待验。

**2026-12-28 远端播放**　[三台实物、过期授权和历史引用](../evidence/ENG-COS.md#远端播放器和换片引用)已分层验证。原云版本在浏览器解码，两个视频均播放至结束。三台在独立中台私有卷完成换版、按摘要改引用和删除保护。正式工作台自动预览、同批云端换片及物理回收未签收。

**2026-12-28 留存决定**　按用户要求，[本次测试对象及分片留存](../evidence/ENG-COS.md#测试数据留存决定)，不申请删除权限。早期记录中的物理回收要求对本次测试数据取消。桶 ACL 审计、正式工作台自动预览和同一项目云端换片仍分开核验。

**人工验收**　[未完成项目与通过标准](../human-acceptance.md#eng-cos)

**锁版复核**　[查看 c80d5e44 判定与原始记录](../evidence/ENG-COS.md#close-1228)

## 验收标准

- [x] 中台显式选择存储驱动，缺省仍为本地模拟。选择 COS 后缺少配置、权限不足或网络异常时明确报错，不静默切换存储。永久凭据不进入业务仓、浏览器、日志、报告或截图。
- [x] 三台直传、来源预检、匿名拒绝与异命名空间拒签已有分层记录。桶策略全量审计单列。
- [ ] 补验片内断流与中台重启后的正式页面恢复。分别从 IC、CY、JM 使用合成账号完成浏览器直传、分片中断续传、上传确认、预览、Range 读取和下载。核对原始摘要、不可变版本和换片后的旧引用。重复确认不创建重复版本。
- [x] 验证临时授权过期、续签、撤权、只读角色、重复请求、失败重试与引用保护。测试对象与分片依清单保留。回收逻辑由模拟桶验证，真实云端未执行物理删除。
- [x] 复测本地模拟与真实 COS 两种路径，分别记录双仓提交、脱敏回执、缺口及清理结果。验证回退后已存对象仍能按原版本读取。缺真实证据时保持未签收，不将模拟结果计入真实联调。
