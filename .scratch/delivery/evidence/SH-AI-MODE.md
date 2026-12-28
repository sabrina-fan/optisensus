# SH-AI-MODE 验收证据

<a id="close-1228"></a>

## 2026-12-28 · c80d5e44 证据复核

版本　90e26116、eac88bad、20455573、c49c958c，合入 9fa558b4，中台 94b76532。

复跑　本机中台与合成供应商就绪后，在 apps/api 用 `node --test test/{ic-010-tool-json,qa-ic-ai-runtime,qa-cyref-vision,qa-cyref-motion,qa-ai-egress-cy,book-free-repair-http}.test.mts`，在 apps/web 用 `pnpm exec playwright test ic-010-board-mcp ic-010-tool-json ic-017-script-video qa-ai-transcription --workers=1`。

结果　首败 api-red、web-red3、cy-red、vision-red、motion-red。IC 默认自动，费用明示，高级设置收起。完整异构参数及 12 项上限不能无损严格化，强制严格零订单。专用信号仅追加一次，重启三轮四笔，撤权、预算不足和失败不重投，同键无重复提案。分镜正文与 JM 固定流程未加工具。CY 取帧、风格、配方及图书按能力首选。API 97、回环 20、CY 补验 16、Web 4+1 通过。CY-012 原全流程缺模拟报价，补合成报价后新旧正式页单条各一单，批量未签收。此票只核协议，原文差异和批量复验仍由 QA-AI 跟进。

原始记录　../sh-ai-mode-1228/.cache/sh-ai-mode-1228/ 下 report.md、models.ndjson、vendor.ndjson、vision-final.ndjson、published.png、cy-web、book-page-log、book-legacy-log。

相邻工作树路径以业务仓工作树根目录为起点。
