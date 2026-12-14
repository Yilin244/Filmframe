# FilmFrame Studio v0.2.0 本机验收报告

- **验收日期**：2026-12-14
- **版本跃迁**：`v0.1.1`（基线提交 `f001513` / 标签 `v0.1.1-baseline`） → `v0.2.0`（核心离线油画引擎 `art-5.0` + `editorial-2.0`；现役 Skill `D:/antigravity/skills/filmframe-cli` 同期精准同步至 `art-5.0`）
- **本机环境**：Windows 11 x64 · Windows PowerShell 5.1 · Node `v24.22.2` · pnpm `12.3.4` · Electron `40.0.0` · electron-builder `26.18.0`
- **历史基线**：前版验收报告留存本机 `logs/v020/acceptance-v0.1.1.md`（大体积测试截图与实图矩阵已于验收全通过后依规清理以释放磁盘空间，本文档不包含无效样图链接）。

---

## 一、核心升级摘要

1. **彻底零 AI / 100% 离线确定性 `art-5.0` 油画引擎（`packages/core` & `packages/cli`）**
   - 新增唯一真相源 `packages/core/src/document/art-presets.mjs`（导出 `ART_STYLE_LEVELS`、`ART_EXTEND_LEVELS`、`resolveArtRecipe`），经 `@filmframe/core` 与 `@filmframe/core/document` 双出口供核心渲染器、CLI 与桌面 UI 共用。
   - 实现 `artStyle`（1–5 档：写实罩染 · 细腻画意 · 经典厚涂 · 印象奔放 · 大刀写意）与 4 项连续微调联动（`artBrushScale`、`artAbstraction`、`artImpasto`、`artChroma`），融合积分图软最小 Kuwahara 保边底稿归纳、动态笔触层裁剪与湿画法混色、无散度卷曲流场笔意、印象派冷暖色偏及可变厚涂浮雕斜率。
   - 实现 `artExtend`（0–4 档：收束框内 · 含蓄微溢 · 自然舒展 · 大胆延展 · 破界漫游），支持左右山脉余脉（含远山大气透视与strata层次）、多弯 S 形河流/浅滩支流、云海漫逸与前景散笔延展（`art.extensions` 实录），并通过平滑归零包络严格保证上方 1:1 照片与底部/侧边文字色卡净白隔离带零侵入。
   - `packages/cli` 新增 `--art-style`、`--art-extend`、`--art-brush-scale`、`--art-abstraction`、`--art-impasto`、`--art-chroma`，全量支持 `render`、`plan`、`execute`、`inspect`；非 `art` 档缓存（`planner.mjs`）剔除全部 13 个 `art*` 字段确保 0 缓存击穿。

2. **ACR + Capture One 专业暗房桌面重构（`packages/desktop`）**
   - 完全重构 `darkroom.css` 为纯中性深灰色板（`#1A1A1A / #232323 / #2A2A2A / #313131`）、冷静雾蓝强调色（`#4C9AFF`）、`2px–3px` 工业精密圆角与 `tabular-nums` 等宽数字，彻底清除蓝偏底色、金色按钮与呼吸闪烁点（改用 `2px` 顶部流动条并保留上一帧不闪烁）。
   - 新增 `Sliders.tsx`：`SteppedIntensitySlider`（还原胶囊离散刻度轨道、蓝色进度填充、圆点刻度与纯白圆形手柄、重置按钮）、`DarkroomSlider`（双击复位、单击原地切换数字输入框、联动态低饱和区分）及 `SegmentedBar`（替换 8 项枚举 `<select>`）。
   - 重构 `InspectorPanel.tsx` 为 `308px` Capture One 五分页图标工具台（`mount` / `oil` / `editorial` / `delivery` / `advanced`），联动场景与舞台页签；压实 `TopBar`（`36px`）、`FilmstripSidebar`（`216px` / `68px` 纯图卡片）、`StageViewport`（含底部 `10%–400%` 对数缩放滑块）与 `QueueDrawer`（`32px`）。

---

## 二、主仓全量自动化测试与打包复验结果

| 检查项 | 实测结果 | 退出码 | 核心数据与说明 |
| :--- | :--- | :---: | :--- |
| `pnpm test` | 全部通过（0 fail / 0 skip / 0 cancel） | `0` | core `88/88` + bridge `1/1` + documents `2/2` + worker `1/1`，合计 **92/92** |
| `node scripts/pixel-check.mjs` | 全部通过 | `0` | `master` 柔白画册 SHA-256 = `0db6d9bde272803ee1d7ec9218c64b78d148ab793afdb919ac2fe94bbb6b8d6c`（与 `v0.1.0`/`v0.1.1` **逐字节一致**）；`art-5.0` 双跑一致 = `ac365b44f3729f3d30d036074c619f95119448c2dd0d3317fd70cf2048d355ed`（`seed=215901133`, `workSize=[1199,799]`） |
| `typecheck` & `build` | 全部通过 | `0` | `tsc --noEmit` 0 错误；`electron-vite` 完成 `main`、`preload`、`renderer` 三端构建 |
| 开发态 E2E（`test:dev`、`test:e2e`、`test:v011`、`test:experience`、`test:drop`、`test:ipc`、`test:v020`） | 全部通过（0 console error） | `0` | `1280×800` 与 `1440×900` 均零横向/纵向溢出（栏宽 `216 / ... / 308`）；`v020.mjs` 验证五分页、两枚主控刻度滑块、4 项连续微调、舞台缩放与桌面/CLI 同源导出 JPEG SHA-256 一致（`d09747ae81387b6d1c9bc72b6b332831f233917003e753cbd29553c92a4bddbc`） |
| `pnpm run build:win` & `verify:win` | 全部通过 | `0` | 核验 44 个解包文件（原生模块、6 套字体、核心源码与 `render-worker.mjs`）哈希一致，`IPC PASS`；`exe` SHA-256 = `d922a4c71b95faf39d9b60a716d2faad1f55175213c7555f97bee7360469099e`，`asar` = `360e6472662293390c460061dc2cbbfeac30f0dcf0b229389e6feec10a9d9eb9` |
| 打包版 `FilmFrame Studio.exe` 全套 E2E（`v011`、`experience`、`e2e`、`drop`、`v020`） | 全部通过（0 console error） | `0` | 与开发态行为完全一致，艺术卡导出同源 SHA-256 = `d09747ae81387b6d1c9bc72b6b332831f233917003e753cbd29553c92a4bddbc` |
| 便携 ZIP 特殊路径解压实启（`特殊路径 # [01] % 空格`） | 全部通过 | `0` | `FilmFrame-Studio-0.2.0-win-x64.zip`（306 文件，`188,975,948` 字节，SHA-256 `6bc14294331de15c781f313fc898a4022fabc57727ed6e2a6c8070e3a0b29885`）；解压后实启跑通 `ipc.mjs`（取色 52 ms / 母版 90 ms / 视频 98 ms / 艺术 589 ms）与 `v020.mjs` |

---

## 三、现役 Skill 同步升级与视频流水线零回归核验

- **升级前完整备份**：已提前归档至 `backups/filmframe-cli-art42-backup-20261214-1217.zip`（504 文件，`zipfile.testzip()` 校验无误）。
- **精准同步边界**：仅同步 `art-presets.mjs`、`art-silhouette.mjs`、`art.mjs`（兼容无 `fontSpec` 导出的 `theme.mjs`），并在 `presets/index.mjs`、`planner.mjs`、`cli.mjs`、`tests/art.test.mjs`、`SKILL.md`、`README.md` 中合入 `art-5.0` 与 6 个 `--art-*` 开关；100% 保留原有 68 项品牌 Logo 资产、视频渲染核心、三组 `chapterGroups`、`chapterTags` 与 `MAMIYA 7` 胶片标签逻辑。
- **全量与零回归结果**：
  - 现役 Skill `npm test`：**73/73 通过**（原 72 项 + 新增 `art-5.0` 专项测试，0 fail / 0 skip）。
  - `node logs/v020/skill-video-baseline.mjs --verify`：`VERIFY_ZERO_REGRESSION_PASS`（68 项保留生产资产及 7 项核心基线输出——含横竖 video、超宽全览、双联/三联逐拍显影、`--raw-border`、柔白画册、2.35:1 电影遮罩、章节分流与 EXIF Logo 匹配——与升级前 `logs/v020/skill-video-baseline.json` **SHA-256 逐字节一致**）。
  - 现役 Skill 与主仓同参数渲染 `art-5.0` 输出对比：`core` 与 `skill` 输出 JPEG SHA-256 同为 `3b990ffff5e9f05ce63719bce9f4c5885a7f80bb2c8dc1c24aea90b15d7ae432`。

---

## 四、独立真眼视觉审片结论

1. **界面审片（9 张实拍截面与参考滑块图比对）**：全域中性深灰无偏色、无金色装饰或闪烁呼吸点；`artStyle`（`3 / 5 档`）与 `artExtend`（`2 / 4 档`）双离散刻度滑块精准复现参考图的胶囊刻度轨道、雾蓝进度填充、离散圆点与纯白圆柄；Capture One 五分页图标工具台、4 项连续联动滑块、舞台对数缩放滑块及 `1280×800` / `1440×900` 布局零重叠零截断。
2. **油画矩阵审片（`style 1..5` + `extend 0..4`）**：`style 1 → 5` 从写实罩染细腻水波与林枝逐级演进至经典厚涂、印象流场与大刀写意阔笔体块，色彩冷暖层次饱满且高档不脏糊；`extend 0 → 4` 左右绵延山脊余脉（含远山大气透视）与多弯 S 形冰川河流逐步大幅舒展融入暖古亚麻纸底，上方 1:1 照片区与下方题跋、四色色卡始终保留洁净留白隔离带，零碰撞零污染。

---

## 五、Git 交付

- 基线标签：`v0.1.1-baseline`（`f001513`），正式发布提交见 `main` 最新提交及 `logs/v020/git-status.txt`（仅含源码、文档与单测升级，忽略所有 `logs/`、`release/`、`out/`、`tmp/`、`backups/` 及 `node_modules/`）。
