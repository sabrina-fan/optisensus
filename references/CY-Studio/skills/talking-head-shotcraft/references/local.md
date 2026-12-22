# 本机运行说明

从 Skill 根目录看 `runtime.json`（安装时生成）。其中 `python` 是 Python 可执行文件，`projectRuntime` 是安装有 Remotion 的本地目录。脚本直接接收 Windows 绝对路径，素材、转录、渲染均走本地。

```powershell
$skillRoot = Join-Path ([Environment]::GetFolderPath('UserProfile')) '.codex/skills/talking-head-shotcraft'
$config = Get-Content -LiteralPath (Join-Path $skillRoot 'runtime.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$entry = Join-Path $skillRoot 'scripts/pipeline.py'
& $config.python -X utf8 -B $entry prepare 'D:/raw/口播.mp4' 'D:/project/episode/edit' --language zh
```

`prepare` 输出 `source.json`、`transcript.json`、`transcript.md` 和初始 `plan.json`。同一源在同一项目中复用转录，切换语言或素材用新目录。初始 `plan.json` 的 `keeps` 覆盖全长，`scenes` 为空，实际编辑前替换它们。可为 `captions` 填写校对后的源时间字幕数组，省略该键时复用识别句。移除画面上已经烧录的字幕不能靠再加一层字幕，遇到已烧字幕的素材应检查裁剪或关闭新增字幕。

```json
{
  "title": "如何用一条口播解释一个流程",
  "keeps": [{"start": 2.1, "end": 11.9}, {"start": 13.0, "end": 22.8}],
  "captions": [{"start": 2.18, "end": 4.24, "text": "从一条原始口播开始"}],
  "scenes": [
    {"start": 2.1, "end": 7.2, "mode": "presenter", "title": "从一条原片开始", "label": "口播原声", "side": "left"},
    {"start": 13.1, "end": 22.3, "mode": "diagram", "title": "口播驱动画面", "label": "拆解流程", "items": [{"at": 13.45, "title": "对齐语音", "body": "先标出每段话的位置"}, {"at": 16.52, "title": "重排画面", "body": "用图示承接信息"}]}
  ]
}
```

源时间单位为秒。`keeps` 按原顺序、互不重叠，每段至少 0.25 秒。场景须完整落在一个保留段内，可留空档显示无字卡的原片。`presenter` 可指定 `side` 和 `focus`（0–100 的横向裁剪焦点）。`diagram` 搭配 1–4 个简明步骤，可加 `asset`，值为项目 `assets/` 下本地真实截图的文件名，仅支持 jpg/png/webp，先核对来源。复杂解释可直接改生成的 `remotion/Film.tsx`，`build` 会刷新 `data.json` 和主视频片段，保留已存在的 TSX。

## 按审核阶段导出

`build` 读取项目的 `plan.json`，写出 `edl.json`、`master.srt` 和 `remotion/`。各阶段使用独立工作目录或版本，使用同一素材时可以复用 `source.json` 和转录文件。

**排版截图。** 为候选排版只搭需要展示的画面，用原片帧、真实字幕和最终画幅。`build` 后可用下面的命令导出单帧。`--frame` 使用合成帧号，结合 `edl.json` 从源时间定位，选择元素已经就位且文字可读的帧。按方案和画面用途命名 PNG。

```powershell
$draftJob = 'D:/project/episode/style-v01'
& $config.python -X utf8 -B $entry build $draftJob
$project = Join-Path $draftJob 'remotion'
$cli = Join-Path $config.projectRuntime 'node_modules/@remotion/cli/remotion-cli.js'
$oldNodePath = $env:NODE_PATH
$env:NODE_PATH = Join-Path $config.projectRuntime 'node_modules'
Push-Location -LiteralPath $config.projectRuntime
try {
    & $config.node $cli still (Join-Path $project 'index.tsx') TalkingHead (Join-Path $draftJob 'style-v01-presenter.png') --frame=30 "--public-dir=$project/public"
} finally {
    Pop-Location
    $env:NODE_PATH = $oldNodePath
}
```

**约 10 秒预览。** 截图确认后，将预览项目的 `plan.json` 中的 `keeps` 限定到所选源时间，成片时长取各保留段之和。把场景和节拍设在实际保留区间内，沿用确认版的构图。`--test` 只设测试模式和半分辨率，输出时长由项目决定。用 ffprobe 核对导出时长和音轨，实际检查字幕、动效、音效与原声的同步。

```powershell
$previewJob = 'D:/project/episode/preview-v01'
& $config.python -X utf8 -B $entry build $previewJob
& $config.python -X utf8 -B $entry render $previewJob 'D:/project/episode/preview-v01.mp4' --test
```

**成片。** 预览确认后，从确认版延展全片 `plan.json` 和 Remotion 工程，使用全片目录重新 `build`、`render`。正式渲染按实际 Remotion 使用许可配置。

启动 Studio 时从 `$config.projectRuntime` 运行本地 CLI `studio <项目的绝对路径>/remotion/index.tsx --public-dir=<项目的绝对路径>/remotion/public`。本地运行库已缓存浏览器。若单独使用 HyperFrames CLI，从本地运行目录下的 `npm-bootstrap/package/bin/npm-cli.js` 设置 `npm_execpath`，并按 HyperFrames 启动器文档传固定版本 `0.9.70`。日常口播使用其分镜方法即可。
