# 火山引擎 AI MediaKit 开通指南

无限画布的深度捕捉、端点检测与人声分离已在隔离环境通过 MP-005 调用。三项能力共用一把测试密钥。已有有效配置时跳过创建和保存。三项能力分别发布和验收，暂不需要开通 fal。

## 1　开通服务

1. 用公司授权的火山引擎账号登录 [AI MediaKit 控制台](https://console.volcengine.com/imp/ai-mediakit)，确认当前账号和项目属于测试环境。已开通可跳到下一步。
2. 按页面提示查看协议和费用，确认后开通。分别查看[深度动作捕捉](https://docs.volcengine.com/docs/intelligent-processing/deep-motion-capture?lang=zh)、[人声背景音分离](https://docs.volcengine.com/docs/intelligent-processing/separate-voice?lang=zh)与[语音端点识别](https://docs.volcengine.com/docs/intelligent-processing/detect-voice-activity?lang=zh)。计费以控制台及[视频工具](https://docs.volcengine.com/docs/intelligent-processing/video-tool-billing?lang=zh)、[音频工具](https://docs.volcengine.com/docs/intelligent-processing/audio-tool-billing?lang=zh)现行说明为准。
3. 进入 [API Key 管理](https://console.volcengine.com/imp/ai-mediakit/settings)，选择创建 API Key。建议命名为 `optisensus-test`，优先为本项目单独创建，仅授予测试所需权限。若页面跳转，从 AI MediaKit 控制台查找「基础配置」或「API Key 管理」，参见[官方准备说明](https://docs.volcengine.com/docs/intelligent-processing/fundamentals?lang=zh)。
4. 若看不到产品、无创建权限或提示申请资格，请让账号管理员确认服务开通状态、项目与三项工具权限。记录页面提示和错误码即可，勿发送凭据或含密钥的截图。无需提供主账号密码、Access Key 或 Secret Access Key。

## 2　在本机保存

在这台 Mac 的 zsh 终端完整粘贴下面的命令。看到输入提示后，再从控制台复制 API Key，粘贴并按回车。输入时屏幕不显示字符。完成后清除剪贴板。不要把密钥写进命令、聊天或工单。

```zsh
(
  set +x
  set -eu
  umask 077
  cd "$HOME/Desktop/tc-agent-runtime"
  file=.secrets/platform-mediakit.env
  git check-ignore -q -- "$file" || { echo '路径未被 Git 忽略，已停止'; exit 1; }
  mkdir -p .secrets
  [[ ! -L .secrets && ! -e "$file" && ! -L "$file" ]] || { echo '路径为链接或文件已存在，已停止'; exit 1; }
  read -rs 'mk_key?粘贴 AI MediaKit API Key 后按回车：' </dev/tty
  echo
  [[ -n "$mk_key" && "$mk_key" != *[[:space:]]* ]] || { echo '输入为空或含空白，已停止'; exit 1; }
  set -C
  printf '%s\n' "VOLCENGINE_MEDIAKIT_API_KEY=$mk_key" 'VOLCENGINE_MEDIAKIT_BASE_URL=https://mediakit.cn-beijing.volces.com' > "$file"
  unset mk_key
  chmod 600 "$file"
  grep -q '^VOLCENGINE_MEDIAKIT_API_KEY=.' "$file" && echo '已保存，未调用 API'
)
```

看到「已保存，未调用 API」后，向主线程回复 **AI MediaKit 已保存到中台本机配置** 即可。若文件已存在，先核对是否已有可用配置，勿直接覆盖。若密钥外泄，请立即在控制台吊销并重新创建。

## 3　接入与验收交接

`~/Desktop/tc-agent-runtime/.secrets/platform-mediakit.env` 和上述两个变量仅用于交接。保存文件不会启用服务。服务启动时注入 `PLATFORM_MODEL_CREDENTIAL_KEY`。获授权后，由中台管理员通过 `POST /v1/models/credentials` 加密入库，分别发布三项能力配置。浏览器只提交业务请求，中台通过 Bearer 鉴权。凭据与签名链接不得进入日志。

| 工单 | 提交任务 | 成功后核对 |
|---|---|---|
| [MP-DEPTH](../.scratch/delivery/issues/MP-DEPTH.md) | [深度动作捕捉 API](https://docs.volcengine.com/docs/intelligent-processing/submit-deep-motion-capture-task-api?lang=zh) · `POST /api/v1/tools/video-depth`，传 `video_url` | 及时取回 `result.video_url` 并归档。先验画布灰度视频，再验复刻轨迹。官方仅交付 HEVC 相对深度视频，未提供原始矩阵。逐帧内容和灰度方向另验 |
| [MP-VAD](../.scratch/delivery/issues/MP-VAD.md) | [人声背景音分离 API](https://docs.volcengine.com/docs/intelligent-processing/separate-voice?lang=zh) · `POST /api/v1/tools/separate-voice` | 分别确认人声和背景轨，验收只混入背景声与新配音的效果。Audio 已取回双轨，叠声处音效明显受损，默认保留原版兼容混音 |
| [MP-VAD](../.scratch/delivery/issues/MP-VAD.md) | [语音端点识别 API](https://docs.volcengine.com/docs/intelligent-processing/detect-voice-activity?lang=zh) · `POST /api/v1/tools/detect-voice-activity`，传 `audio_url` 或 `video_url` | `result.voice_segments` 中起止时间以秒表示，保留两位小数的来源精度。核对短句、停顿、音乐及换配音混音结果 |

仅在获准后用合成短片和限时可读链接联调。保存任务 ID，通过 `GET /api/v1/tasks/{task_id}` 异步查询。401 核对密钥有效性，403 核对项目及权限，429 按限流提示退避。提交结果不明时先对账，禁止盲目重提或切换供应商。只记录脱敏任务标识、错误码、耗时、用量和验收结论。

## 4　直连记录与实施注意事项

- [本地上传](https://docs.volcengine.com/docs/intelligent-processing/media-input-and-upload?lang=zh)先[申请上传地址](https://docs.volcengine.com/docs/intelligent-processing/request-media-upload-url?lang=zh)，按返回方法及请求头上传二进制。首次两个任务均因重复拼接 `mediakit://` 返回 `InvalidFileId`。本次 `result.file_id` 已包含协议，原样使用后成功。查单须检查最终状态，HTTP 200 仅表示请求成功。
- [深度动作捕捉](https://docs.volcengine.com/docs/intelligent-processing/deep-motion-capture?lang=zh)每次一个有效视频，最长 10 分钟，最高 2K，当前默认 `standard`。完成后在临时链接失效前取回，官方标注有效期 24 小时。3 秒合成片输入与输出均为 480×270、30 fps、90 帧，逐帧 PTS 一致。纯色画面未验证近白远黑或运动轨迹。
- VAD 实测返回 0.25–1.12 秒与 1.05–2.88 秒，重叠 70 ms。保留原始回执中的区间用于对照，混音按并集处理。原版 160、250、60 ms 的相邻边界已在模拟回环核对，真实端点有偏移。分离工具单独验收，时间对齐仍用 VAD。
- 以上为初次直连。后续统一网关 8 单中 6 单成功、2 单失败，费用未知。见[逐帧和复刻轨迹](../.scratch/delivery/evidence/MP-DEPTH.md)及[双轨和端点实测](../.scratch/delivery/evidence/MP-VAD.md)。测试实例已回收，不能据此认定生产档案已启用。

## 5　三项工具的请求与返回

以下按 2026-12-27 核对的火山官方接口编写。三项均为异步工具。管理员由交接材料配置网关地址与加密凭据。网关按已发布的模型配置取用凭据。只向火山 API 发送 `Authorization: Bearer <服务端密钥>`，提交 JSON 时设置 `Content-Type: application/json`。上传和下载使用各自的授权地址，不转发 Bearer。示例中的媒体地址和幂等标识均为占位值。

### 深度视频 · MP-DEPTH

**项目限制优先**　原版 `popost/depth.py`、`replica.mjs` 与业务库 `depth_jobs_frame_check` 均限 1～5400 帧。按 30 fps 工作时间轴计算，最长 180 秒。供应商 10 分钟上限仅用于适配器校验，不能据此放宽业务限制。超过 5400 帧在付费送单前拒绝，不自动截断。

按[深度动作捕捉 API](https://docs.volcengine.com/docs/intelligent-processing/submit-deep-motion-capture-task-api?lang=zh) 调用 `POST /api/v1/tools/video-depth`。

```json
{"video_url":"https://example.com/source.mp4","model":"standard","client_token":"depth-job-001"}
```

- 必填 `video_url`，当前仅支持 `standard`，省略时用默认值。输入可用 MP4、FLV、TS、AVI、MOV、WMV、MKV 等。按第 4 节检查有效视频流、时长和分辨率，超限时先提示或按已验收的预处理策略转换，保留原片时间映射。
- 读取 `result.video_url` 与 `result.duration`（秒）。下载 HEVC 后用 FFprobe 检查帧率、帧数、逐帧时间戳、尺寸和时长。FFmpeg 解码相对深度，OpenCV 在业务侧计算轨迹。不能把单次 30 fps 样例当作供应商精度保证。

### 人声背景音分离 · MP-VAD

按[人声背景音分离 API](https://docs.volcengine.com/docs/intelligent-processing/separate-voice?lang=zh) 调用 `POST /api/v1/tools/separate-voice`。下例为已验证的双轨方案。

```json
{"video_url":"https://example.com/source.mp4","scene":"Audio","output_format":"wav","client_token":"separate-job-001"}
```

网关只传 `video_url`、`audio_url` 之一。官方分离接口在两者同时出现时优先视频。音频可用 MP3、M4A、WAV 等。输出默认 `aac`，也支持 `mp3`、`wav`、`m4a`、`flac`。按实际场景检查 `result.duration` 及对应轨道。

| scene（区分大小写） | result 下的音轨字段 | 换配音时保留 |
|---|---|---|
| `Audio`（默认通用）、`Music`（音乐） | `voice_audio_url`、`background_audio_url` | 背景轨 |
| `Drama`（短剧）、`Narrate`（口播）、`Game`（游戏） | `voice_audio_url`、`music_audio_url`、`sfx_audio_url` | 音乐轨和音效轨 |

测试中 `Audio` 已完成双轨归档，`Narrate` 的三轨诊断未通过归档与质量核验。核对轨道角色、解码后起点、时长、相位与混音峰值。只叠加所需背景轨和新配音。缺轨或对齐异常时提示，不能把原人声混回去。音频工具的时长上限单独核实，不沿用深度视频的 10 分钟限制。

### 语音端点识别 · MP-VAD

按[语音端点识别 API](https://docs.volcengine.com/docs/intelligent-processing/detect-voice-activity?lang=zh) 调用 `POST /api/v1/tools/detect-voice-activity`。

```json
{"audio_url":"https://example.com/source.wav","client_token":"vad-job-001"}
```

- `audio_url` 与 `video_url` 必须且只能传一个。支持 MP3、M4A、WAV、WMA、AMR、AAC、OGG、FLAC 等音频，也可直接传含音轨的视频。原版 160 ms 最短人声、250 ms 最短静音和 60 ms 补边作为对照条件，官方接口未列出对应调参字段。
- 核对 `result.duration`、`segment_count` 和 `voice_segments` 数量。每段 `start_time`、`end_time` 单位为秒，精确到小数点后两位。转整数毫秒后校验起止、排序和范围，保留原始精度。成功且无人声对应空数组和计数 0。字段缺失或任务失败不得当作静音。
- 按第 4 节覆盖重叠回归。原版兼容混音用区间并集，自动旁白按镜头内首末人声边界调整延迟和语速。实录配音保持原速。

## 6　上传、查单与计费保护

1. **选择输入。** [媒体输入指南](https://docs.volcengine.com/docs/intelligent-processing/media-input-and-upload?lang=zh) 支持公网 HTTP(S)、`mediakit://`、`vod://`、`tos://`。本项目优先使用任务期间可读的短期 HTTPS 签名地址或授权本地上传。腾讯 COS 可提供签名 HTTPS 地址，不拼接火山 TOS 协议。
2. **上传本地文件。** [申请上传地址](https://docs.volcengine.com/docs/intelligent-processing/request-media-upload-url?lang=zh) 用 `POST /api/v1/tools-sync/request-media-upload-url` 和空对象 `{}`。按 `result.method` 向 `upload_url` 发 PUT，携带 `upload_headers`、匹配的媒体类型和原始二进制流，避免表单编码。单文件上限 5 GB，上传地址有效 24 小时，不支持断点续传。上传成功后按第 4 节保证 `file_id` 只有一个协议前缀。上传原件保留 30 天，任务拉取的临时副本在结束后 15 天内清理。涉及私有素材先核对留存授权。
3. **提交与防重。** 按[基础概念及幂等说明](https://docs.volcengine.com/docs/intelligent-processing/fundamentals?lang=zh)，异步任务默认按账号和核心参数在成功提交后 24 小时内去重。中台先落库逻辑任务与 `client_token`（区分大小写，最多 64 个可打印 ASCII 字符），同一提交重试复用原值，不同工具分别生成。结果不明先查原单，明确重新执行才换新值。同步申请上传地址不适用该幂等机制。
4. **查单。** 提交时校验 `success` 和 `task_id`，记录脱敏 `request_id`。用[任务查询 API](https://docs.volcengine.com/docs/intelligent-processing/query-task?lang=zh) 在 30 天查询窗口内核对状态。`running` 继续等待，`completed` 校验结果，`failed` 读取 `error.code/type/param`，错误详情可能包含签名地址，须脱敏。未知状态保留待核对。等待时间与退避策略可配置。
5. **回调。** 可选 `callback_url` 优先于全局地址，`callback_args` 最多 512 字节，只放不含凭据的关联标识。[官方回调](https://docs.volcengine.com/docs/intelligent-processing/event-callback?lang=zh) 当前不提供签名。只允许回调触发已知任务复查，用服务端鉴权查单确认归属和终态后才归档、结算。接收成功返回 HTTP 200，失败可能在 5、10、30 秒后重试。回调丢失可主动查单。
6. **取消。** [取消 API](https://docs.volcengine.com/docs/intelligent-processing/cancel-async-task-api?lang=zh) 使用 `POST /api/v1/tasks/terminate`，`task_ids` 每批最多 10 个，适用于排队或准备中的任务。逐单核对结果，取消尽力执行，可能已消耗资源。已确认取消的迟到产物不展示，平台实际消耗和用户预留额度分开处理。
7. **归档。** 深度或分离默认产物链接从生成起有效 24 小时，重新查单不会续期。下载前校验来源，及时写入受控存储，业务只引用归档版本。若另行授权并配置 `media_output_destination`，返回的 VOD 或 TOS 资源标识需按对应协议读取。VAD 直接保存结构化时间区间。
8. **限流与计量。** 官方[默认配额](https://docs.volcengine.com/docs/intelligent-processing/fundamentals?lang=zh)按主账号汇总子账号，异步接口合计 40 QPS，异步处理并发 20，申请上传地址 20 QPS。按控制台实际额度配置，项目和队列共享限额。可选 `queue_id` 用于分账。中台按能力、逻辑任务和供应商任务关联用量，查单与回调并发只结算一次，未知费用保持未知。
