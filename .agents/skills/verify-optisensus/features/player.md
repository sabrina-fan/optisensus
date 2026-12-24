# 媒体工具
## Sub-features
合成代理视频、定位、截图、下载、最近六张。
## How to get to it (user POV)
打开 devices/media/player.html，选择合成片段，定位完成后点“截取当前帧”，下载并检查图片。
## Driving it with Playwright
运行 `pnpm test:media` 验证代理，再运行 `pnpm migration:verify`。未选文件时按钮禁用。每隔 0.25 秒取一张，核对七个文件的时间名、PNG 签名、480×270 和像素标记。列表最后一张时间应为 0.50 秒。
## Gotchas
播放器验证用 PNG。CY 的正式 JPEG、长边 1280、可变帧率及后台计量另测。保留六张仅指页面列表。
