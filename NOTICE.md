# FilmFrame Studio 0.1.1 · 第三方署名

项目新增工程代码按根目录 MIT 许可提供。原 FilmFrame CLI 1.2.1 的算法、第三方依赖与字体保留原归属。参考版本为 art-4.2 与 editorial-2.0，适配包括模块拆分、预览、取消、字体、标注数据及桌面工作台。此前工具的历史来源及许可全文保留于 licenses/NOTICE_CN.md、Milai-Apache-2.0.txt、Borderify-CC-BY-4.0.txt。历史说明描述其各自版本，不表示本发行包含米徕、Borderify 网页或商标包。未随附品牌 Logo 或用户照片。

| 组成 | 来源 | 许可文本 |
| --- | --- | --- |
| Inter、Source Code Pro、Noto Sans SC、Noto Serif SC | 各字体项目贡献者，原始文件未改名 | 随字体的四份 SIL OFL 1.1，见 assets/fonts |
| Electron / Chromium / Node.js | Electron 项目及上游贡献者 | 发行目录内 LICENSE.electron.txt、LICENSES.chromium.html 等 |
| sharp 0.34.5、@img/*、libvips | Lovell Fuller、libvips 和各上游作者 | Apache-2.0、LGPL 及组件许可，见平台包 LICENSE 与 versions.json |
| @napi-rs/canvas 0.1.80 及平台绑定 | NAPI-RS contributors | MIT，见 @napi-rs/canvas/LICENSE |
| exifr、detect-libc、semver、@img/colour | 各 npm 包贡献者 | 随 npm 包保留 MIT、Apache-2.0 或 ISC |
| React、React DOM、scheduler、Zustand、Lucide、Tailwind CSS | 各项目作者 | 构建时收集原始许可文本至 licenses/ui |

Windows 目录中的原生库独立于 app.asar 存放。可在 resources/app.asar.unpacked/node_modules/@img 下查看实际 DLL、版本和许可。相关源码入口为 [sharp](https://github.com/lovell/sharp/tree/v0.34.5)、[sharp-libvips](https://github.com/lovell/sharp-libvips)、[libvips](https://github.com/libvips/libvips)。本地验证包未签名，不包含全部上游对应源代码归档。对外发布前需核对实际分发版本、许可、源码交付及原始代码权属。
