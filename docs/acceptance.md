# FilmFrame Studio v0.4.0 本机验收报告

- **验收日期**：2026-12-14
- **版本跃迁**：`v0.3.0`（标签 `v0.3.0`） → `v0.4.0`（`abstract-2.0` 半具象引擎 + `art-5.2` 五纸基典藏工艺 + 徕卡暗房画廊风 UI 重塑；现役 Skill `D:/antigravity/skills/filmframe-cli` 同期精准同步至 `art-5.2` + `abstract-2.0`）
- **本机环境**：Windows 11 x64 · Windows PowerShell 5.1 · Node `v24.22.2` · pnpm `12.3.4` · Electron `40.0.0` · electron-builder `26.18.0`
- **历史基线与空间留存**：前版报告已归档至 `logs/v040/acceptance-v0.3.0.md`；临时视觉 QA 样图、截图矩阵及冗余临时输出已于验收后清理。

---

## 一、核心升级摘要

1. **独立离线半具象/抽象画引擎（`abstract-2.0` · `abstract-gen.mjs` / `abstract-presets.mjs` / `abstract-render.mjs`）**
   - 建立 NMS 脊线轮廓追踪（`featureLines`）、等比画心适配（`fitArtRect`）与 OKLab 网格聚类底座，新增 **5 档原图还原度 `abstractFidelity`（`1..5`，默认 `3`）**，默认保留约 **50%–70%** 原图可辨识明暗与地貌结构：
     - `woodblock`：新增保形色版与关键墨版木刻轮廓线（Keyblock）；
     - `swiss`：淘汰早先水平矩形块套路，升级为自适应 BSP + 梯度方向斜切多边形色面构成；
     - `topo`：升级为分层设色地貌晕块 + 测绘轮廓线与主脊线；
     - `mineral`：升级为空间没骨水彩、内部色界回晕、柔和边缘羽化与干笔淡墨勾勒。
   - 保留 `abstractDensity`、`abstractPalette`、`abstractPaper`、`abstractLayout`、`abstractShowPalette`、`deliverProfiles` 多档组合、外部透明 PNG 覆写与严格缓存隔离。

2. **五种油画纸基典藏工艺升级（`art-5.2` · `art-papers.mjs` / `art-presets.mjs` / `art.mjs`）**
   - 新增 `artDecor: 'rich' | 'minimal'`（CLI `--art-decor`，默认 `rich`），为五种纸基注入收藏级工艺装饰（严格隔离于 1:1 主照片与题跋/色卡区外）：
     - `linen`：内画框双线压痕、古铜角标（L 型护角）与画室抬眉/落款；
     - `postcard`：`CARTE POSTALE` 抬眉、内画齿孔邮票、双环邮戳与 `PAR AVION` 微印；
     - `album`：古典相片三角插角、遇到抬头书眉自动退让（`avoidRects`）的版心双线框；
     - `cotton`：双层压凹画槽、盲压凹框、对位准星（registration marks）、立体干印钢印与石墨铅笔编号；
     - `xuan`：细洒金箔、乌丝双线画栏、腰圆引首闲章与文末朱白双印。
   - 切换 `artDecor = 'minimal'` 时保留纯正纸基纤维底纹并取消典藏叠加装饰。

3. **徕卡暗房画廊风 UI 重塑（`packages/desktop`，遵循 `gemini-frontend-design`）**
   - 视觉语言全面转向 **徕卡暗房画廊质感**：哑光深炭黑背景（`#111110`）、温润纸白文字（`#DCD8D0` / `#F2EFE9`）、纸白主行动按钮（`#EFECE4`）、克制哑光香槟铜高亮（`#C9A97D`），内嵌本地 `Inter`（Regular/Medium/SemiBold）字体与 3 阶清晰字号层级（支持 `prefers-reduced-motion`、`tabular-nums`）。
   - **精简右侧参数面板**：保留顶栏、左侧胶片条与底部队列栏，移除界面上不必要的 `α > 8`、SHA256、未匹配器材依据与大段说明文案，折叠 `画布与标注`（进入标注时自动展开）、`器材与外部插画`（绑定或显式打开时保持展开）、`视频构图阈值`、`字体映射详情`。

---

## 二、主仓全量自动化测试与打包复验结果

| 检查项 | 实测结果 | 退出码 | 核心数据与说明 |
| :--- | :--- | :---: | :--- |
| `pnpm test` | 全部通过（0 fail / 0 skip / 0 cancel） | `0` | `@filmframe/core` `93/93` + `bridge/documents` `4/4` + `@filmframe/desktop` worker `1/1`，合计 **98/98** |
| `node scripts/pixel-check.mjs` | 全部通过 | `0` | `master` 柔白画册 SHA-256 = `0db6d9bde272803ee1d7ec9218c64b78d148ab793afdb919ac2fe94bbb6b8d6c`（**逐字节零回归**）；`art-5.2`（`linen`, `seed=215901133`, `workSize=[1199,799]`）SHA-256 = `352ded50a27ac60a4e6db419dcf666cf46aff2ebc0204fa7c92fa1267f6cf1f6`；`abstract-2.0`（`seed=2907692127`）SHA-256 = `70c439906a673fa8020acb2236e0c21538b192576cbb3fcd6edbb2ecc3821120` |
| `pnpm run build`（`tsc --noEmit` & `electron-vite build`） | 全部通过 | `0` | TypeScript 0 错误；`main`、`preload`、`renderer` 三端构建无警告阻断 |
| 桌面端 7 项 Electron E2E（`ipc`、`v030`、`v020`、`v011`、`e2e`、`experience`、`drop`） | 全部通过（0 console error） | `0` | 全流程覆盖拖放、多档交付切换、标注拖拽、吸管取色、字体配置与取消清理，布局零溢出 |
| `pnpm run build:win` & `pnpm --filter @filmframe/desktop run verify:win` | 全部通过 | `0` | `verified 48 files`，`exe` SHA-256 = `94600cf3dcc00e3d79a9a5638f190b8766fa59b827835f288f42bedb5968b8ea`，`asar` SHA-256 = `21413b14a06b926f04bcd047eadbcc2c3df9d4a77d2b2037036c2c9c89e4e394` |
| 打包版 `FilmFrame Studio.exe` 实启 `ipc.mjs` & `v030.mjs` | 全部通过（0 console error） | `0` | `V030_E2E_PASS packaged`（`version: '0.4.0'`, `art: 'art-5.2'`, `abstract: 'abstract-2.0'`, `multiDeliver: ['abstract','art','master']`, `xuanSha = 8845c5884b336c4bffb3053203a8c9cbae428f8fe13781a0e1525fdf44e20426`, `abstractSha = 0f6eaeeb75718b50573072a9e65482c17c53ffe7322c8979aea2b07d59d68f36`） |

---

## 三、现役 Skill 精准同步与视频流水线零回归核验

- **同步前备份**：已归档至 `backups/filmframe-cli-v030-backup-20261214-1929.zip`（`114` 文件，`7,460,331` 字节，SHA-256 `d31f2346aa9f13ba838dea0d4f58e524667e5e4f9321d4b8074ac7d24e3faf9d`，`zipfile.testzip()` 校验无误）。
- **精准同步边界**：仅同步 `art-presets.mjs`、`art-papers.mjs`、`art.mjs`、`abstract-presets.mjs`、`abstract-gen.mjs`、`abstract-render.mjs`（并将 `./document/*` 适配为本地平铺导入），精确补丁 `presets/index.mjs`、`planner.mjs`、`cli.mjs`、`tests/art.test.mjs`、`tests/abstract.test.mjs`、`SKILL.md`、`README.md`；`100%` 保留 `68` 项品牌 Logo 资产、视频渲染核心、`src/preview.mjs`、`src/theme.mjs`、`chapterGroups`、`chapterTags` 与 `MAMIYA 7` 胶片标签逻辑。
- **全量与零回归结果**：
  - 现役 Skill `npm test`：**78/78 通过**（0 fail / 0 skip）。
  - `node logs/v030/skill-video-baseline.mjs --verify`：`VERIFY_ZERO_REGRESSION_PASS`（`preserved= 68 cases= 7`，全部保留资产与剪映视频/柔白画册基线 **SHA-256 逐字节一致**）。
  - 双仓同参数输出 SHA-256 一致性（**9/9 全通**）：
    - `art-linen-rich` = `2db481f705bc035924cf97ae0d72534c49e54c7befac00a06bf6b2385311141d`
    - `art-cotton-rich` = `5fa6c754a55a2023de9e8aa042949300e7040abb2127e6c414bc5002847fda01`
    - `art-xuan-rich` = `53ac9acef4adc950240f30c6c841bf5c01ffe95c9971751a476560a7bf911a9a`
    - `art-xuan-minimal` = `7abe2840da050bd07dfdb8980d230fb5de47918457cf67ee8d13ea1a75bb55d5`
    - `abs-woodblock` = `02bdfeefd4ee132e1770d9a06d7b8a3579c13356354b0a72e01752d461aa36c4`
    - `abs-swiss` = `4e6574cf19e6051a1177e86c27ecb5517e0e7881841d030982c94d8a096b750d`
    - `abs-topo` = `ec25ddddc8814b2da6e8644b043c057229269b7c2ae38103cd20a022dbd13bd2`
    - `abs-mineral` = `8b64e4ed6abfce627e1c94cec5020b1dd21fefc2fabf87ef58821657309e4059`
    - `abs-swiss-f5` = `37f7512c45ddc6789e1b2311daa68a633262a0e79949629d880babc2475c9d9d`

---

## 四、真眼视觉审片与缺陷修复记录

1. **半具象（`abstract-2.0`）与典藏纸基（`art-5.2`）13 组样图全检**：
   - 核验 `woodblock` / `swiss` / `topo` / `mineral` 在 `abstractFidelity = 1 / 3 / 5` 下的画面识别度与流派分化；修复 `mineral` 外缘出现暗色水渍框环问题（通过 `smoothstep` 包络将回晕严格限定在内部色斑交界处，外围自然羽化消融）。
   - 核验 `linen` / `postcard` / `album` / `cotton` / `xuan` 典藏与 `minimal` 克制模式输出；修复 `album` 纸基顶部 `MONOGRAPH ARCHIVE · FOLIO 01A` 书眉与双线版心框重叠问题（`addTopHeaderLine` 返回占用矩形并加入 `avoidRects` 自动退让）。
2. **徕卡暗房画廊风桌面界面截图核验**：
   - 在 `1280×800`、`1440×900` 及空工作区、全部 5 个子面板/标签页下确认哑光深炭灰层次、纸白按钮、香槟铜焦点、三阶字体排印与右侧折叠精简均清晰克制，无遮挡与溢出。

---

## 五、Git 交付

- 上一基线标签：`v0.3.0`；本次发布标签：**`v0.4.0`**，提交于 `main` 分支（仅包含源码、字体资产、测试与验收文档更新，不纳入 `logs/`、`release/`、`backups/`、`tmp/` 或未跟踪内部规划草稿）。
