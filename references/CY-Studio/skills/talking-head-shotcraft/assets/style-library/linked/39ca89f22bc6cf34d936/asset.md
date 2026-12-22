# 来源、实际复用与许可

本包V3.3更新于2026-10-24。固定版本用于复现，不代表未来最新版。本版不再分发旧版三套成片模板、案例视频或它们的素材目录。

## 工具分工

| 项目 | 固定来源 / 版本 | 本包实际使用 |
|---|---|---|
| video-shotcraft | [43bd349a](https://github.com/Vincentwei1021/video-shotcraft/tree/43bd349a136651865ecfa6ea1cf012f6e957d304) | 124卡/150变体索引、16套配色参数、8组演示外观和9套模板主题的中文适配样张、原始配方与部分TSX参考。用于科普和网页/产品展示；并未把所有组件移植到HyperFrames |
| knowledge-video | [a212c0d2](https://github.com/Win-Hao/knowledge-video/tree/a212c0d28ac69c3831a08512f5ad921c132ecd45) | 借鉴核实资料→素材→美术→分镜→短预览→成片检查的流程；补绘6个已核实案例方向（色卡风仅核实名称），附来源文档；未合并其全部模块 |
| HyperFrames | [官方仓库](https://github.com/heygen-com/hyperframes)，0.8.181 | 默认实际渲染器；本包提供空白HTML/SVG/GSAP画布和检查、导出脚本 |
| Remotion | [官方项目](https://github.com/remotion-dev/remotion) | 直接执行Shotcraft TSX时的可选路线；本包默认运行环境未安装它 |
| GSAP | 3.14.2，[标准许可](https://gsap.com/standard-license/) | 本地可寻址时间轴，保留许可头 |
| OpenCC JS | [官方仓库](https://github.com/nk2028/opencc-js)，1.4.2 | 仅转换显示文案与字幕，保留旁白原稿和字幕时间；MIT AND Apache-2.0 |
| Edge TTS | [项目](https://github.com/rany2/edge-tts)，7.3.1 | 普通话旁白；依赖外部服务，可用性可能变化，不附账号或密钥 |
| FFmpeg / FFprobe | npm平台安装器，详见锁文件 | 混音、编码、时长与音轨检查 |

### 动态预览与源码的区别

工作包内保存配方索引和部分源码快照，具体源路径见 `references/upstream/sources.json`。保留的原始TSX只是参考；在HyperFrames制作时需要适配成可寻址HTML/SVG/GSAP时间轴。

图鉴和三候选页面直接嵌入[Shotcraft官方画廊](https://vincentwei1021.github.io/video-shotcraft/library.html)的媒体链接，按可见范围加载。不下载、不随包复制这150条MP4。在线媒体可能更新或失效，不能把它们说成固定源码版本下逐条重新渲染的结果。预览需联网；离线时仍可查看静态JPG与本地配方。

## 分发说明

新增工作流程、原创脚本、图鉴页面可随包复制、修改与用于项目。第三方代码、字体、图片及工具仍遵循各自许可，不统一重标许可。

- Shotcraft摘录：Apache-2.0，保留 `assets/licenses/Shotcraft-Apache-2.0.txt`。knowledge-video：MIT，保留其许可。
- 简体版使用完整Noto Sans SC；繁体版视频使用完整Noto Sans TC，图鉴界面仍用SC。均为SIL OFL 1.1，字体与对应许可随包，初始化共享所选完整视频字体并复制许可，源工程打包时实体化字体。
- OpenCC JS依赖随 `npm ci` 安装；发行包的许可证复制在 `assets/licenses/OpenCC/`。词组转换不替代专名和地区习惯的校对。
- GSAP与Remotion自有条款分别见上方链接及[Remotion许可](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md)。采用不同渲染路线前由Agent核对适用条件。
- 纸艺与手绘静态示意图为制作过程生成的插画；不代表真实人物、统计或产品承诺。用户参考视频未打包。
- 08“真实照片＋标注”：原图 **Red braised pork (20141106191221)**，作者 **N509FZ**，[Wikimedia Commons来源](https://commons.wikimedia.org/wiki/File:Red_braised_pork_(20141106191221).JPG)，[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。已裁切、加说明。08预览、08详卡及含它的“精选示例-9张总览.jpg”和“全部视觉选项-32项总览.jpg”按同许可分享；其他不含该照片的独立卡不受此项牵连。
- `synthesize_sfx.py`是程序生成音效的可选脚本，无外部采样。本包不分发Mixkit原始录音，也不附整套音效库；配音和SFX需结合每条新文案制作及试听。
- 不附整套上游仓库、旧成片、用户原始参考片、账户凭证或依赖缓存。

## 新增视觉样张

L01—L08及H00—H08按固定源码参数重新排版为中文示意场景；K01—K06按文档案例说明重绘，均不是原作者成片截图。K06完整参数尚未查明，不承诺复刻。两张新增插画（拼贴背景、学习桌面摄影感插图）由图像生成工具生成，提示与来源类型保存在 `assets/gallery/source-art/provenance.json`；不作为真实人物或历史证据。

新增Noto Serif SC、LXGW WenKai TC样张字体子集来自Google Fonts，SIL OFL 1.1；对应许可证随包。仅用于固定图鉴文字，不覆盖任意新视频。最终影片继续使用完整Noto Sans SC/TC字体。

全部源选项清单见 `catalog/visual-coverage.json`，逐项来源见 `catalog/visual-options.json`。上游完整案例文档与主题描述保存在 `references/upstream/` 并沿用各自仓库许可。

## 知识案例事实边界

“学习金字塔”没有按原稿的5%—90%记忆数字制作。戴尔经验之塔与后来传播的百分比图不能混为一谈；通用固定记忆率缺乏可核验依据，已经剔除。

资料入口：

- [Masters，2013](https://doi.org/10.3109/0142159X.2013.800636)：对 learning pyramid 的批评与证据审视。
- [Subramony 等，2014](https://eric.ed.gov/?id=EJ1057239)：对戴尔经验之塔与数字记忆图的来源梳理。
- [Freeman 等，2014](https://pmc.ncbi.nlm.nih.gov/articles/PMC4060654/)：特定高等教育 STEM 情境下主动学习的综合证据，不能推出所有主题通用的百分比。
- [Fiorella 与 Mayer，2014](https://www.sciencedirect.com/science/article/abs/pii/S0361476X14000022)：学习准备与教别人相关研究；不能保证教过就精通。

红烧肉只是理解“讨论、实践、解释、反馈”的生活类比。苏格拉底式提问采用学习情境原创例子，不把现代教学步骤冒充苏格拉底唯一原文定律。
