# FilmFrame Studio 0.4.0

一个离线摄影暗房。桌面端负责选片、标注、实时预览和队列，CLI 用于重复执行与批量工作。两个入口共用 @filmframe/core、art-5.2、abstract-2.0 和 editorial-2.0。全流程本地运行，不需要账号、密钥、模型或 Agent。

## 直接运行 Windows x64 版

打开 `packages/desktop/release/win-unpacked/FilmFrame Studio.exe`。若使用 ZIP，先完整解压，保留 EXE 旁的 resources、DLL、locales 和许可证。此版本为本机验证用未签名目录包，未制作安装器。

1. 拖入照片或文件夹，或使用顶栏按钮。JPEG、PNG、TIFF 和 WebP 可用，RAW 与 HEIC 会提示跳过。左下角选择输出目录，默认在导入位置旁创建 _filmframe_out。
2. 在右侧选择全局默认或当前任务。每项右侧的回转按钮移除覆写。选择双档会导出 Video 和 Master。艺术档会同时生成艺术卡和 Master。舞台顶部的圆点表示实际交付档位。切换预览不会改写计划，只有显式更改交付设置或使用油画场景才会切换交付档位。
3. 切到艺术 → 原图标注。在虚线取景区内框选细节、水光、天空、雪面或树枝。拖动框调整位置，拖动右下角调尺寸。按住 Shift 可从已有框内新建。右侧可上下调序或删除，后项优先。用吸管点选强调色，或恢复自动取色。滚轮缩放，按住空格拖动画面。
4. Ctrl 或 Shift 选中 2–3 张，合并为跨页。在右侧拖动顺序，使用左右键或数字 1/2/3 切换拍点。逐拍开启时最后一拍与主图字节相同。可拆回单图。
5. 点击右侧「柔白画册」切换到极简、柔白、实底组合。在画册面板输入作品题名并拖入透明 PNG 或无损 WebP。绑定时使用照片的 SHA-256，并按 alpha > 8 测量有效覆盖。建议先保存映射再保存计划。未保存的绑定也会在保存计划时询问映射位置。
6. 导出当前或整卷，队列显示进度、缓存、耗时和警告。可取消并重试。输出目录中的 rendered-manifest.json 用于下游流程，preview.html 可本地浏览。对来自他人的计划，打开前检查照片、素材和输出路径。

## 0.4.0 工作台操作

- **独立离线半具象/抽象画引擎（`abstract-2.0`）**：`woodblock`（套色版画 + 木刻墨版）、`swiss`（瑞士构成：自适应 BSP 与梯度斜切多边形色面）、`topo`（地形等高线：分层设色地貌与测绘轮廓线）、`mineral`（矿石淡彩：空间没骨水彩与干笔淡墨勾勒）四大流派全面升级，新增 **1–5 档「原图还原度（`abstractFidelity`）」**（默认 3 档），默认保留约 50%–70% 原图可辨识结构，继续搭配 3 版式、3 纸底、1–5 档密度与色卡开关。
- **五种典藏级艺术纸基工艺（`art-5.2`）**：`linen`（内画框压痕、古铜角标与画室落款）、`postcard`（`CARTE POSTALE` 抬眉、内画邮票、双环邮戳与 `PAR AVION` 微印）、`album`（古典相片三角插角、自动退让双线版心框与书眉）、`cotton`（双层压凹槽、盲压凹框、对位准星、立体干印钢印与铅笔编号）、`xuan`（细洒金箔、乌丝双线画栏、腰圆引首闲章与朱白双印）；新增 **`artDecor`（`rich` 典藏 / `minimal` 克制）**开关，所有元素严禁侵入 1:1 照片区与文字色卡。
- **徕卡暗房画廊风界面**：哑光深炭黑墙面、纸白主行动键、克制香槟铜高亮与内嵌三阶 `Inter` 排版；精简右侧参数栏，折叠非常用配置并隐藏内部哈希与冗长提示。

- 右侧「油画明信片」把当前交付和预览切为艺术档。题跋可直接回车换行。隐藏日期会把 artDate 保存为空字符串，适合扫描日期不等于拍摄日期的照片。
- 画册中的英文作品题名按宽字距大写排印。程序化油画和透明抽象插画分别在艺术档和柔白画册中使用。器材插图默认关闭。选择「新增器材」登记图片、ID 和别名后，分别为机身和卷材选择自动、显式留空或指定条目，再打开显示器材插图。
- 「铭牌、帧号与 EXIF」可在光标处插入变量，启用画面 EXIF 后可选 Logo 文件或目录。自动模式按机身和镜头信息匹配文件名。高级设置中可切换字体目录，查看当前任务生效的六个字体来源。目录文件名沿用 assets/fonts 中的文件名，缺失或不可用时逐项回退。
- 「章节导入」会重新建立工作区。按目录分流前可配置常规、精选和胶片分组，输入关键词及对应标签。可为精选快闪增加画廊副本。超宽或超长照片启用对应全览后，在视频预览里切换标准展宽和全览。
- 「电影遮罩」可以在空工作区导出独立透明窗 PNG。选择画幅比例或手填，自定义多组输出尺寸，用逗号分隔。生成后可点文件或打开目录。
- 新建和关闭时会检查未保存的计划和映射。导出时关闭窗口也会要求确认。取消关闭后保留当前任务。

## 开发与复验

建议 Node 24 与 pnpm 12.3.4。新机器首次安装依赖和 Electron 分发包需要网络，后续运行桌面包无需网络。所有命令在仓库根目录逐行运行，兼容 Windows PowerShell 5.1。

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

关闭开发窗口后可逐项复验。

```powershell
pnpm typecheck
pnpm test
pnpm build
pnpm --filter @filmframe/desktop test:dev
pnpm --filter @filmframe/desktop test:ipc
pnpm --filter @filmframe/desktop test:e2e
pnpm --filter @filmframe/desktop test:drop
pnpm --filter @filmframe/desktop test:v011
pnpm --filter @filmframe/desktop test:v020
pnpm --filter @filmframe/desktop test:v030
pnpm --filter @filmframe/desktop test:experience
pnpm --filter @filmframe/desktop pack:win
pnpm --filter @filmframe/desktop verify:win
```

根命令 `pnpm build:win` 等效于 pack:win。集成测试会在 tmp 下创建独立测试照片和输出，并启动 Electron 窗口。窗口自动化使用真实文件和渲染，测试脚本指定系统对话框选择结果。遮罩的一键打开测试截获系统打开调用并核对路径。首次构建前请先安装完整的开发依赖。回归包含 100MP 和超长幅实图，按单个测试文件顺序执行，建议预留数 GB 磁盘和足够内存。系统缺少 Windows 示例风景时测试会在 tmp 内生成输入。

## CLI

```powershell
$cli = 'packages/cli/bin/filmframe.mjs'
node $cli --help
node $cli inspect '.\input\原图 # [01].jpg' --json
node $cli render '.\input' -o '.\output' --profile both --dry-run --json
node $cli plan '.\input' -o '.\plan.json' --profile master
node $cli execute '.\plan.json' --dry-run --json
node $cli execute '.\plan.json' -o '.\output' --json
node $cli render '.\input\原图 # [01].jpg' --profile art --art-paper xuan --art-decor rich --work-title '远岸' --art-date= -o '.\art'
node $cli render '.\input\原图 # [01].jpg' --profile abstract --abstract-style swiss --abstract-fidelity 3 --work-title '远岸' -o '.\abstract'
node $cli spread '.\left.jpg' '.\right.jpg' --profile video --progressive -o '.\spread'
node $cli matte --ratio '2.39:1' --sizes '3840x2160,5760x3240' -o '.\overlays'
```

详见 [计划、画册与清单契约](docs/plan-contract.md)。只读素材请显式指定其他输出位置。可设置环境变量 FILMFRAME_READONLY_ROOTS，以系统路径分隔符列出需额外保护的目录。默认不附带商业商标，允许通过 --logo-dir、--logo 或计划配置用户自有素材。字体见 [字体说明](assets/fonts/README.md)。

## 架构和边界

- packages/core 为唯一引擎，提供 ESM API、参数校验、作业准备、排版、绘制、画册、取景、OKLab 色卡与计划文件读写。document 子路径只导出浏览器可用的纯数据操作。
- packages/cli 是参数与文件入口。桌面主进程只负责安全窗口、对话框、路径授权、媒体协议与工作线程调度。预览、缩略图和批量分别调度，取消通过共享中止标志传递。已经进入原生编码的单步需要返回后才能完成取消。
- 交互预览默认长边 1400、质量 84、sRGB。预览专用油画工作网格最长 192 像素，纸底采样最长 320 像素，使用同源油画与纸纹算法。大图和慢磁盘耗时会变化。正式 Art 在最终画作网格直接绘制，不放大预览成品。色彩与细节以导出文件为准。
- 预览和缩略图共用 200 MiB LRU 上限。媒体资源通过 filmframe-media 协议和真实路径比对访问，链接中文及特殊符号使用 URL 编码。
- .npmrc 与 pnpm-workspace.yaml 使用扁平依赖。electron-builder 直接使用当前平台已安装的 Electron，解包 Worker、core、字体与 N-API 依赖。GitHub Actions 模板在推送和 PR 时跑验证，v 开头的标签构建 Windows x64 和 macOS 两种架构。模板仅上传构建物。
- [MIT](LICENSE) · [第三方署名](NOTICE.md) · [本机验收](docs/acceptance.md)
