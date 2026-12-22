# 代码动画库本地调用指南

本机安装目录为 `D:\CodeAnimation`。四个 JavaScript 库用 npm 发布包安装在 `node_modules`，Manim 用 PyPI 发布包安装在独立的 `manim-env` 环境。JavaScript 依赖版本可查 `package.json` 和 `pnpm-lock.yaml`。

| 库 | 本地版本 | 适用风格 | GitHub |
|---|---|---|---|
| Motion Canvas | 3.17.2 | 二维叙事、动态图解、文字与图形编排 | [motion-canvas](https://github.com/motion-canvas/motion-canvas) |
| Manim Community | 0.22.1 | 数学推导、函数图像、几何变形 | [manim](https://github.com/ManimCommunity/manim) |
| Three.js | 0.187.0 | 实时三维、材质、灯光、镜头运动 | [three.js](https://github.com/mrdoob/three.js) |
| p5.js | 2.4.0 | 生成艺术、粒子、程序化纹理 | [p5.js](https://github.com/processing/p5.js) |
| Anime.js | 4.5.0 | SVG、网页交互动效和逐项错峰动画 | [anime](https://github.com/juliangarnier/anime) |

## 浏览器预览

在 PowerShell 执行 `& 'D:\CodeAnimation\start.cmd'`，或双击 D 盘目录中的 `start.cmd`。服务仅监听本机。若链接已经能打开，则服务已启动。

- [Motion Canvas 编辑器](http://127.0.0.1:5183/)，示例项目是 `motion\project.ts`，场景是 `motion\scene.tsx`。
- [Three.js、p5.js、Anime.js 示例](http://127.0.0.1:5183/browser.html)，从 `browser.html` 和 `browser.js` 开始。Three.js 和 Anime.js 使用模块导入，p5.js 由 HTML 加载本地浏览器构建，再用 `new window.p5(...)` 创建实例。

## Manim 视频渲染

```powershell
Set-Location -LiteralPath 'D:\CodeAnimation'
.\manim.cmd -ql --media_dir rendered manim_demo.py ShapeShift
```

样片位于 `D:\CodeAnimation\rendered\videos\manim_demo\480p15\ShapeShift.mp4`。新场景替换命令中的脚本和类名即可。Python 虚拟环境使用本机 Codex 的 Python 3.12 基础运行时。使用 `MathTex` 的场景另需本机 TeX 工具链。
