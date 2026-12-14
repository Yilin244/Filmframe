# FilmFrame Studio v0.1.1 本机验收

2026-12-14 · Windows 11 x64 · Node 24.22.2 · pnpm 12.3.4 · Electron 40.0.0 · electron-builder 26.18.0。根测试在 Windows PowerShell 5.1.26100.9818 中运行。下列日志和实拍位于交付机器的 logs/v011/，不随 Git 或发行包提交。前版报告保留在该目录的 previous-acceptance.md。

## 1. 测试与构建

所有命令在工程根执行，桌面命令的完整形式为 `pnpm --filter @filmframe/desktop <脚本名>`。桌面版与 CLI 均使用本地 @filmframe/core。

| 命令或脚本 | 实测结果 | 退出码 | 证据 |
| --- | --- | --- | --- |
| pnpm test | core 85/85，含原 79 项和新增 6 项。另有 3 项文档契约及 1 项双线程集成。合计 89/89，失败、取消、跳过均为 0 | 0 | all-tests.log |
| node scripts/pixel-check.mjs | 正式母版、Art、种子和画作尺寸与变更前相同 | 0 | pixels-0.1.0.json、pixels-0.1.1.json |
| typecheck、test:dev、build | tsc --noEmit 无错误，开发窗口 DevTools 错误 0，Vite 完成三个入口构建 | 0 | test-dev.log、build.log |
| test:v011、test:experience | 第 3 节六条新增路径与 P1 扩展验证 | 0 | test-v011.log、test-experience.log |
| test:e2e、test:drop | 原 A–E 全流程、拖放、画笔、重置和映射回读通过 | 0 | test-e2e.log、test-drop.log |
| pack:win | 生成 packages/desktop/release/win-unpacked | 0 | pack-win.log |
| verify:win | 43 项关键文件逐项匹配，实启打包进程，校验安全参数、未授权读取拦截、两种原生模块、6 种内嵌字体、渲染与取消 | 0 | verify-win.log、unpacked.json |
| 打包版 v011、experience、e2e、drop | 同一套脚本换用成品 EXE，四组全部通过，无应用控制台运行错误 | 0 | packaged-v011.log、packaged-experience.log、packaged-e2e.log、packaged-drop.log |

复验打包版可在 PowerShell 中逐行运行。

```powershell
Set-Location packages/desktop
$exe = (Resolve-Path -LiteralPath 'release/win-unpacked/FilmFrame Studio.exe').Path
node tests/v011.mjs $exe
node tests/experience.mjs $exe
node tests/e2e.mjs $exe
node tests/drop.mjs $exe
```

## 2. 新增六条场景

| 场景 | 成品与交互证据 |
| --- | --- |
| 1. 预览档位 | both 下切换视频、母版、艺术，切换前后另存的计划深比较一致，实际产物含 video、master。art 下切换三档保留 art。跨页禁用艺术，交付圆点、仅预览提示和显式切换按钮均验证。 |
| 2. 柔白画册 | 快捷场景写入极简、柔白、实底和铭牌开关。绑定透明图、登记机身、指定相机和卷材留空，开启器材图。实测白色纸面与 abstract、title、camera 三项，题名 STILL WATERS。预览三个落版区域均检测到实绘像素。桌面和 CLI 强制重绘 JPEG 的 SHA-256 同为 `ad308f69c5c23f213c4f2b8a31d057c5ee6dccecf829b7d35cdc9438a8a8db53`。另验证自动 EXIF 识别、删除器材后清理引用、低分辨率插画提示与 576 × 156 目标尺寸。 |
| 3. Art 扫描件 | 使用含真实日期字段的测试照片，校验开关禁用日期、关闭后恢复自定义日期或 EXIF。保存计划和导出清单中日期均为 `""`。题名「冬日，湖岸」，两行题跋保留换行和前导空格，typesetting 读回两行。成品 1601 × 1930，照片 1:1，油画直绘 888 × 592。 |
| 4. Logo 与字体 | 未授权的 logo、logoDir、fontDir 请求均拒绝。选择自动匹配目录并显示 EXIF 后，正式 logoRect 为 x=1111、y=915、48 × 13，指定单张文件同样出图。显示 6 个字体来源，清除自定义路径后回退。单测另覆盖混合字体并发、损坏字体和后续默认任务。 |
| 5. 无图电影遮罩 | 工作区 0 张时按 2.39:1 导出 3840 × 2160 和 5760 × 3240。实读 PNG 的 Alpha 列，透明窗分别高 1606、2410 像素，其余黑边完全不透明。未授权输出被拒绝，允许打开输出目录及生成文件。 |
| 6. 清空字段 | masterMaxEdge、frameNo、tag、videoBase 全部经输入、清空和预览，保存的 job 不再包含这四个字段。舞台错误 0。 |

截图为真实 Windows 成品 EXE 窗口。使用本机 Windows 示例风景、测试 EXIF 和自绘透明测试素材。作品题名与题跋为本次测试输入。系统选取对话框由测试返回路径，关闭确认由测试分别回答取消、确认。遮罩打开按钮在 shell.openPath 处截获并核对路径。图像生成、解码、Worker、IPC、文件读写与 CLI 重绘均真实运行。

- [柔白画册、英文题名和机身插图](../logs/v011/packaged/editorial.jpg)
- [艺术卡、两行题跋和隐藏日期](../logs/v011/packaged/oil.jpg)
- [独立电影遮罩](../logs/v011/packaged/matte.jpg) · [字体来源](../logs/v011/packaged/fonts.jpg) · [全览](../logs/v011/packaged/overview.jpg) · [拍点焦点](../logs/v011/packaged/steps.jpg)
- [六场景测量记录](../logs/v011/packaged/evidence.json)

## 3. P1 逐项复验

- 固定配色提示和一键极简、原生透明外缘提示、美术馆背景说明、原厂黑边和片门切换均通过。
- 横幅、竖幅、超宽、胶片、跨页与全部筛选通过。1280 × 800、1440 × 900 外窗未出现整体或工具栏横向溢出。第 1 拍保留键盘焦点时按 3，旧焦点为虚线，当前拍背景为 rgb(53,46,37)，aria-pressed 为 true。
- 六个题注变量逐个插到文本光标处。配置三组目录、关键词标签和精选另出画廊后，章节自动产生 5 条任务，包含精选快闪和同图画廊。超宽 1400 × 420、超长 418 × 1400 分别切到 1400 × 788 全览，再切回原比例。
- 未保存时取消关闭和取消新建均保留原任务，确认新建清空状态。已保存工作区运行导出时也能拦截关闭，随后取消导出，工作目录无锁残留。
- 原测试对交付档位的设置改用检视器显式操作。修复过开发窗口启动等待、状态圆点影响无障碍名称、图片校验与快速编辑同时发生时丢失所选文件，以及筛选状态继承到新工作区的问题。

## 4. 像素与文件完整性

固定照片和单行题跋在整改前、后分别真实绘制。母版含抽象插图、全大写题名与相机图。两个版本的种子均为 215901133，落版油画 1199 × 799。原有单行路径保持字节一致。含显式换行的题跋现按段排印，属于本次预期改变。

| 项目 | SHA-256 |
| --- | --- |
| v0.1.0 / v0.1.1 同参数画册母版 | `0db6d9bde272803ee1d7ec9218c64b78d148ab793afdb919ac2fe94bbb6b8d6c` |
| v0.1.0 / v0.1.1 同参数 Art | `d4ab4341a085c40607b27f1c16b54af88c8a2802aa1d69d844c2824786a5fbc2` |
| FilmFrame Studio.exe | `64f9460b53b076a30cee49b1d53beebcd59e4eac40caf023eff1ca743890c932` |
| app.asar | `7288501f0e193c2845b498252dc9e1e9a27d96579899176bb05911abe6aef834` |
| FilmFrame-Studio-0.1.1-win-x64.zip | `31786659163534faf014c2bb5ea60241e8bace01b41626a7e0e4954c1812b96a` |
| 只读参考源仓开工前与验收后 | `bac01a9c61c4b4838ea95a34b3e8280656cfb251e0a06e2a5df70cf74cd908ca` |

只读参考仓 822 个文件按相对路径和内容做 SHA-256 比较，增删改 0，覆盖源码、测试、配置、文档和缓存。详见 source-before.json、source-after.json。构建 out 与归档的 17 项文件逐字节相等。行尾清理后重新执行全量测试（89/89）、打包、打包版全链路复验，并同步重建便携 ZIP。Windows 目录共 305 项、449306097 字节，ZIP 为 188943718 字节。解压到含中文、空格、#、[01] 和 % 的本地路径，305 项逐一核对一致，另从该路径启动 EXE 并实际完成三档预览、正式出图和取消（取色 50 ms、母版 89 ms、视频 99 ms、艺术 576 ms，IPC PASS）。详见 zip.json、zip-ipc.log。

verify:win 最终复测在本机样图测得取色 48 ms、母版 93 ms、视频 105 ms、艺术 399 ms。此数据仅描述本次样图。Windows x64 未签名，不含安装器。自动化工具有 Node DEP0190 弃用警告。打包器报告其他平台可选包未打入 Windows 目录，目标平台 sharp、libvips、Skia、内置字体均经哈希和运行验证。本次没有执行远程 CI、macOS 构建或外部发布。

## 5. Git 交付

初始分支 main，验收前无历史提交。初始提交包括三个工作区、字体与许可、依赖锁、文档、自动化脚本和 CI 模板。logs、release、tmp、out、node_modules 和本地照片不纳入提交。提交后在 logs/v011/git-status.txt 记录实际提交号及工作区检查结果。
