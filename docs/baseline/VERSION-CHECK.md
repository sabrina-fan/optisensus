# 版本复核

2026-12-20 23:28 PST。已复查远端 HEAD、全部标签、GitHub 最新正式发布和本地三个工作树。历史工作树共用一个 Git 对象库，现已整体移到同级归档。公开仓库取核查当日主分支的源码快照，另保留定制版可获取的源码及 Web 构建文件。详见[保留范围](../../README.md)。

| 工作树 | 精确提交 | 用途 | tsc 错误 |
| --- | --- | --- | --- |
| upstream | [7db8241](https://github.com/tigerowo/infinite-canvas/commit/7db82413a275773e621d3dffc614894e7a1a6b20) | 核查时的 main，包含未发布改动 | 20 |
| release-0.8.6 | [b3d5ac3](https://github.com/tigerowo/infinite-canvas/releases/tag/v0.8.6) | 最新正式版 | 29 |
| canvas | 527e358 | v0.8.5 对比基线，旧 build.sh 使用此目录 | 19 |

main 与正式版相差 55 个文件。两版 Go 测试、前后端构建、本地登录页和 /api/settings 验证均通过。Next 构建跳过类型检查，独立 tsc 未通过。以下路径以项目外的 `optisensus-archive/` 为根。可在 dev 下执行 `sh build-version.sh upstream` 或 `sh build-version.sh release-0.8.6` 复现。产物与截图位于 verified 下各版本目录。详见 [主分支记录](upstream.txt) 和 [正式版记录](release-0.8.6.txt)。

便携版的版本号来自 Electron 元数据，无法确定私有提交。三份公开源码均缺便携版的 4 个页面和 3 个 API 路由，见 [路由差异](audit.txt)。公开版未替换便携版。dist 下仍为原发行内容。

[逐文件核查](versions.txt) 覆盖原 ZIP、解压目录和重打包 ZIP 中的全部 51,975 个文件。另比对 [开发副本及 8 个内嵌 ZIP](sources.txt)。新补的 portable/data/popost-depth、portable/web、portable/运行自检.cmd 和 cy/runtime/render-runtime 清单供查阅，pack.py 仍从原 ZIP 取这些文件。没有据此推定已获取作者完整开发仓库。

CY·Studio 1.3.0 和即梦 20261219 只确认与收到的版本一致。未找到可验证的作者发布源或提交记录。需要作者确认发布标识或提供同版 ZIP 的 SHA-256 才能核定来源与版本。
