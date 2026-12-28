# JM-PROGRESS 开发验收

版本　358663c1，收口基线 bc3db0d1。

复跑　apps/web 下 `pnpm exec playwright test jm-010-generation jm-011-recovery-remake --workers=1`。先用 `pnpm python:sync` 配置本地人脸检测环境。

结果　按父终端 t4r 确认的既有正式页面记录，16/16 通过。核对两份规格和 support/jm-progress.mts、jm-progress-recovery.mts，含口播、带看、重做、切后台、重连、双窗、撤权、丢回执、只读、原单预算与草稿保护。模拟供应商。当前树仅筛选 JM-PROGRESS，口播 1 过，带看提交前人脸检测 502，7 项未运行。doctor 确认缺 .venv/bin/python，按指示未重跑。既有 16/16 原始日志未随本树提供。
