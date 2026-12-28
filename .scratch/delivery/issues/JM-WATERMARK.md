# JM-WATERMARK · 【即梦自动生成工作台】保留渠道水印完成合成与下载

**What to build:** 使用 HappyWan 测试样片时，用户能按原样合成和下载带 AI 水印的视频，无需作出与素材不符的无水印授权声明。后续可按发布档案切换 Seedance。

**Blocked by:** JM-014

**Status:** done

**验收证据**　evidence/JM-WATERMARK.md

**人工验收**　未完成，见[人工验收清单](../human-acceptance.md#jm-watermark)。

**原任务归属**　JM-WATERMARK

**复用核对**　按[视频渠道决定](../video-provider-handoff.md)补齐 [JM-014](JM-014.md) 的带水印路径。先在正式合成页复现必勾无水印授权及 API 的 `JM_WATERMARK_LICENSE_REQUIRED`，核对成片回执中固化的授权字段。

**锁版复核**　[查看 c80d5e44 判定与原始记录](../evidence/JM-WATERMARK.md#close-1228)

## 验收标准

- [x] 在口播和带看中使用合成样片，带水印或水印状态未知时可原样合成、重开、预览和下载。不自动勾选、不伪填授权、不声称已获官方无水印权益。保留素材使用授权、人工复核、版本、项目和成员权限检查。
- [x] 保留原画面和渠道标识，不启用擦除或遮挡。核对输出视频实际解码、时长、音轨、标识和历史版本。合成本身不新增生成订单，不重复扣费。既有授权记录按原值读取。
- [x] 模拟同项目更换档案，HappyWan 旧单按原渠道刷新，Seedance 新任务按选择提交，失败不跨档重发。HappyWan 限功能测试。
