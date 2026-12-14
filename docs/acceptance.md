# FilmFrame Studio v0.3.0 本机验收报告

- **验收日期**：2026-12-14
- **版本跃迁**：`v0.2.0`（基线提交 `7c53d41` / 标签 `v0.2.0-baseline`） → `v0.3.0`（极简机械暗房 UI + 所见即所得联动 + `art-5.1` 五纸基 + 独立离线 `abstract-1.0` 抽象画引擎；现役 Skill `D:/antigravity/skills/filmframe-cli` 同期精准同步至 `art-5.1` + `abstract-1.0`）
- **本机环境**：Windows 11 x64（`10.0.26200`）· Windows PowerShell 5.1 · Node `v24.22.2` · pnpm `12.3.4` · Electron `40.0.0` · electron-builder `26.18.0`
- **历史基线与空间留存**：前版报告已归档至 `logs/v030/acceptance-v0.2.0.md`；大体积测试样图、UI 截图矩阵、实图矩阵与特殊路径临时解压目录已于验收通过后依规清理，本文档不包含失效样图链接。

---

## 一、核心升级摘要

1. **极简机械暗房 UI 与所见即所得双向联动（`packages/desktop`）**
   - 彻底清除高饱和亮蓝（`#4C9AFF` / `#5FA6FF` / `rgb(76, 154, 255)` 零残留）、`24px` 胖胶囊滑块卡片与虚线套盒，重构 `darkroom.css` 为纯中性黑白灰 + 哑光冷银暗房（`Inter`、`Source Code Pro`、`Noto Sans SC` / `Noto Serif SC`），聚焦环统一为 `1px solid`。
   - 统一所有参数滑块（`Sliders.tsx`）为暗房机械刻尺样式，模板管理与参数分组精简直观。
   - 打通 **模式菜单 ↔ 舞台预览 ↔ 工具面板 ↔ 交付开关（`deliverProfiles`）** 所见即所得双向联动（消灭「仅预览 / 交付仍为 XX」割裂提示）：切换 `Video` / `Master` / `Art` / `Abstract` 即同步舞台预览、右侧分栏与交付清单。
   - 新增 5 种艺术纸基实纹色卡与 4 大流派抽象画选板及密度/色调/纸底/版式交互控件。

2. **五种离线程序化艺术纸基（`art-5.1` · `art-papers.mjs` / `art.mjs`）**
   - 新增共享契约 `ART_PAPER_PRESETS` / `ART_PAPER_IDS`（`art-presets.mjs`），实现 5 种零外网、确定性离线纸基：
     - `linen`：老旧亚麻油画布（暖亚麻底料、经纬织纹与岁月包浆）
     - `postcard`：复古厚卡明信片（高克重暖棉卡、分隔线与淡墨邮戳框）
     - `album`：泛黄旧画册内页（氧化道林纸、左侧装订中缝与图录版心）
     - `cotton`：美术馆冷白棉绒纸（近中性冷压棉纸、版画压凹画槽）
     - `xuan`：东方手工宣纸（云龙麻纸纤维丝、淡茶晕边与右下安全角微型朱砂方印）
   - 全部 5 种纸基严格保持照片区 1:1 像素直通及文字/色卡无遮挡隔离。

3. **独立离线抽象画画册引擎（`abstract-1.0` · `abstract-gen.mjs` / `abstract-render.mjs`）**
   - 彻底脱离厚涂油画与柔白画册页脚插画，提供独立档位 `--profile abstract` 及 Browser-safe SSoT `abstract-presets.mjs`：
     - **4 大原创流派（`abstractStyle`）**：`woodblock`（套色版画，默认）、`swiss`（瑞士构成）、`topo`（地形等高线）、`mineral`（矿石淡彩）；
     - **3 种画册版式（`abstractLayout`）**：`asymmetric`（默认非对称画册）、`monograph`（博物图录）、`gallery`（经典居中）；
     - **精细可控参数**：`abstractDensity`（`1..5`）、`abstractPalette`（`faithful` / `muted` / `mineral`）、`abstractPaper`（`chalk` / `warm_cotton` / `gallery_grey`）与 `abstractShowPalette`（四色色卡开关）；
     - **外部资产覆写与恢复**：绑定透明 PNG/WebP 时自动切为 `source: 'external'` 覆写画心，解绑后恢复程序化生成（`source: 'generated'`）。
   - 扩展 `deliverProfiles`（支持 `['video','master','art','abstract']` 任意多档组合），跨页任务显式传多档时自动安全跳过单图档位并记录 `warnings`，非激活档位缓存键严格剔除全部 `14` 项 `art*` 与 `6` 项 `abstract*` 参数实现 100% 缓存隔离。

---

## 二、主仓全量自动化测试与打包复验结果

| 检查项 | 实测结果 | 退出码 | 核心数据与说明 |
| :--- | :--- | :---: | :--- |
| `pnpm test` | 全部通过（0 fail / 0 skip / 0 cancel） | `0` | `@filmframe/core` `93/93` + `bridge/documents` `4/4` + `@filmframe/desktop` worker `1/1`，合计 **98/98** |
| `node scripts/pixel-check.mjs` | 全部通过 | `0` | `master` 柔白画册 SHA-256 = `0db6d9bde272803ee1d7ec9218c64b78d148ab793afdb919ac2fe94bbb6b8d6c`（**逐字节零回归**）；`art-5.1`（`linen`, `seed=215901133`, `workSize=[1199,799]`）SHA-256 = `ac365b44f3729f3d30d036074c619f95119448c2dd0d3317fd70cf2048d355ed`；`abstract-1.0`（`seed=3307433134`）SHA-256 = `a850e7843042577c25c99a7914881a8e9a48bc4d78ee9eaf190bbe7ed32cf1a2` |
| `pnpm run build:win`（含 `tsc --noEmit` & `electron-vite build`） | 全部通过 | `0` | TypeScript 0 错误；`main`、`preload`、`renderer` 三端构建与 `electron-builder` 输出完备 |
| `pnpm --filter @filmframe/desktop run verify:win` | 全部通过 | `0` | 核验 `48` 个解包文件（原生模块、6 套字体、`core/src/*.mjs`、`render-worker.mjs`）哈希全匹配；`exe` SHA-256 = `2049eaa749e6d6ad4a3390717d85de7beda1a5907334bdfe2f44989d1e8d85bf`，`asar` = `fd31c7466ffaa6644399189b5b10aa8cb6ede0e4fab8b42ec47e01c87cbcaf36`；`IPC PASS`（palette `73 ms` / master `111 ms` / video `122 ms` / art `704 ms` / abstract `409 ms`） |
| 打包版 `FilmFrame Studio.exe` 全套 E2E（`e2e`、`v011`、`v020`、`v030`、`experience`、`drop`） | 全部通过（0 console error） | `0` | `e2e.mjs` 实测 `1267×765` 与 `1427×865` 零溢出（栏宽 `211/747/307` 与 `211/907/307`）；`v020.mjs` 艺术输出 SHA-256 = `d09747ae81387b6d1c9bc72b6b332831f233917003e753cbd29553c92a4bddbc`；`v030.mjs` 多档交付 `['abstract','art','master']`、`xuanSha` = `ffb2951a07bd2ac35d450398b3b506166bb2de3273896f53c8963c7b38dad9b6`、`abstractSha` = `e69104ae9ec30001dc6bf041dd5ea1645b7f12bb19021e1e82bb47ba5c7fde60` |
| 便携 ZIP 与特殊路径实启（`特殊路径 # [01] % 空格`） | 全部通过 | `0` | `packages/desktop/release/FilmFrame-Studio-0.3.0-win-x64.zip`（`310` 文件，`189,005,346` 字节，SHA-256 `aed41f32bb20c3e23c1b1750c0479092e58b71afba30ce1433f448b431c7a179`，`zipfile.testzip()` 无误）；特殊路径解压实启跑通 `ipc.mjs` 与 `v030.mjs`（0 console error） |

---

## 三、现役 Skill 精准同步与视频流水线零回归核验

- **升级前完整备份**：已归档至 `backups/filmframe-cli-v020-backup-20261214-1518.zip`（`505` 文件，`1,419,068,967` 字节，SHA-256 `cb6679d32d9b2524ba32ca849dc8e90236beed901f301e35083858949747bbce`，`zipfile.testzip()` 校验无误）。
- **精准同步边界**：严禁整目录覆盖；仅精准同步 `art-presets.mjs`、`art-papers.mjs`、`art.mjs`、`abstract-presets.mjs`、`abstract-gen.mjs`、`abstract-render.mjs`，并适配更新 `presets/index.mjs`、`planner.mjs`（含仅在存在 `outputs.abstract` 时调用 `writeAbstractPreview`）、`cli.mjs`、`tests/art.test.mjs`、`tests/abstract.test.mjs`、`SKILL.md`、`README.md`；`100%` 保留 `68` 项品牌 Logo 资产、视频渲染核心、`src/preview.mjs`、三组 `chapterGroups`、`chapterTags` 与 `MAMIYA 7` 胶片标签逻辑。
- **全量与零回归结果**：
  - 现役 Skill `npm test`：**78/78 通过**（0 fail / 0 skip）。
  - `node logs/v030/skill-video-baseline.mjs --verify`：`VERIFY_ZERO_REGRESSION_PASS`（`68` 项保留资产与 `7` 项剪映/柔白画册基线输出与 `logs/v030/skill-video-baseline.json` **SHA-256 逐字节一致**）。
  - 双仓同参数输出 SHA-256 一致性（`7/7` 全通）：
    - `art-linen` = `6c8d364d4b256d2ab2a7b2184b36197894b81d72cad453ed4fdfbce6980626b5`
    - `art-cotton` = `6a1951f2a1013774f97d6e003c89b5057a0732f85403287054ef8241f05c12`
    - `art-xuan` = `1d25dd01865f25b80a02634c5846a928cb385813f3e01fe20a78914b1eef4084`
    - `abs-woodblock` = `322b64fd37a08637bd5fba1246546e6b9ea45f3a08f3fcc737fb22d303a4884b`
    - `abs-swiss` = `b340a4f172c5487d277c757040ae597b218645614b96c76d5be9248d439870a0`
    - `abs-topo` = `be1c06d5cef5eb6268051415d2bf847dbce98e318b7ae09ab4246729e1b1e9c2`
    - `abs-mineral` = `b66e73d596b76ae79d24b890b55c5c6a82c53c7c2bc3e8e774c860eed64d7026`

---

## 四、独立真眼视觉审片结论（工人 C · 29 张实图全检）

1. **极简机械暗房界面（8 张实拍截面）**：纯中性黑白灰与哑光冷银点缀到位，亮蓝与胖胶囊滑块彻底绝迹，机械刻尺刻度清晰，所见即所得切换与多档状态一致，`1280×800` 与 `1440×900` 布局无重叠截断。
2. **5 种艺术纸基实图矩阵（10 张横/竖实图）**：`linen`（经纬织纹）、`postcard`（棉卡邮戳框）、`album`（氧化纸与左侧中缝）、`cotton`（冷白压凹画槽）、`xuan`（纤维丝与右下微型朱砂印）辨识显著且质感克制，上方 1:1 照片与下方题跋色卡隔离无碰撞。
3. **独立抽象画引擎实图矩阵（11 张，4 流派 × 3 版式 + 外部覆写）**：`woodblock`、`swiss`、`topo`、`mineral` 四大流派构图语言彻底分化（无早期椭圆山脉同质化），`asymmetric`、`monograph`、`gallery` 版式均衡雅致，外部透明 PNG 覆写自然贴合，审片判定 **`VISUAL_QA_PASS`**。

---

## 五、Git 交付

- 基线标签：`v0.2.0-baseline`（`7c53d41`），正式发布提交见 `main` 最新提交及 `logs/v030/git-status.txt`（仅含源码、测试与验收文档升级，忽略所有 `logs/`、`release/`、`out/`、`tmp/`、`backups/` 及 `node_modules/`）。
