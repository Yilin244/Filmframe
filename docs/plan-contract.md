# FilmFrame 本地契约 1.0

CLI 的 plan、execute 与桌面端使用相同结构。所有文件为 UTF-8 JSON，读取兼容 BOM。路径在 JSON 中写作正斜杠，命令行用单引号包住完整路径。相对源图、输出目录和 editorialMap 均以计划所在目录为基准。画册内的素材、sourceRoot 以映射文件所在目录为基准。另存为时把引用解析为绝对路径，保留原有扩展字段。

## plan.json

```json
{
  "schemaVersion": "1.0",
  "output": "./output",
  "options": {
    "profile": "art", "style": "minimal", "theme": "chalk", "bg": "solid",
    "preserveIcc": true, "concurrency": 1
  },
  "jobs": [{
    "id": "A01",
    "sources": ["./input/山口 # [01].jpg"],
    "workTitle": "山口",
    "artGuide": [{"kind":"sky","box":[0.05,0.04,0.95,0.36]}],
    "artAccent": [0.68,0.65]
  }]
}
```

* 选项优先级从高到低为 execute 显式覆盖、job 字段、options、core 默认值。可用 getOptionSchema() 查询枚举值。frameNumbers 可固定片门编号。画面 EXIF 和源图可用的拍摄 EXIF 分开控制。
* guide 顺序为后项覆盖前项。坐标基于 EXIF 旋正并去黑边的取景区，左上为原点。类型为 focus、water、sky、snow、trees。job 直接保存标注无需插画。省略字段时回退到画册条目。空数组明确清除区域。
* spread_pair 的 sources 是以最终顺序排列的 2–3 张照片，progressive 控制逐拍。可选 members 保存合并前的任务，拆分时恢复。Art 只接受单图。双档 both 为 Video 与 Master，art 另附 Master。
* chapterGroups 可设三个目录名，依次对应常规、精选快闪及胶片。CLI 支持 --chapter-groups 'main,flash,film'。tagRules 为按顺序匹配目录片段的对象数组，例如 `[{"contains":"coast","label":"COAST"}]`。卷材与显式标签优先。

## editorial-map.json

```json
{
  "schemaVersion": "1.0",
  "sourceRoot": "./input",
  "photos": {
    "山口 # [01].jpg": {
      "workTitle":"山口",
      "abstract":{"image":"./illustrations/pass.png"}
    }
  }
}
```

在 options.editorialMap 写入映射路径。桌面绑定时以照片原始字节计算 SHA-256，写入 abstract.sourceSha256。独立条目的 guide 和 accent 也支持 entry.sourceSha256，要求 64 位十六进制。预检拒绝冲突或不匹配的指纹。插画使用透明 PNG 或无损 WebP，有效像素采用 alpha > 8，按落版空间检查覆盖。gearAssets 继续支持自定义模型、卷材和素材。

## rendered-manifest.json

items 与 jobs 同序。每项保留 id、sources、nativeDimensions、exif、frameNumbers、warnings、recommendedMotion 及各档 outputs。读取实际 outputs 的 path、photoRects、cardRect、sequenceFrames 和 art 或 editorial 数据。预检只提供布局，Art 以成品记录的 painting 和 workSize 为准。相同输入与配置可用缓存，force 可重算。每个目录使用独立锁，取消后保留已完成的输出以及上次提交的缓存和清单。

## 0.1.1 互通细节

- 舞台的 activeProfile、缩放、取景工具及全览切换不写入交付计划。交付 profile 由 options 和 job 覆写确定。both 生成 Video + Master，art 生成 Master + Art。章节的 videoOnlyWhenBoth 快闪保留原 CLI 例外。
- artDate 缺省使用拍摄 EXIF，空串禁用日期，自定义字符串直接排印。artNotes 保留换行与原始空格。清除 masterMaxEdge、frameNo、tag 或 videoBase 会移除该级覆写。
- logo 可以是 auto、none 或用户选择的图片路径。logoDir 提供自动匹配目录，fontDir 提供字体目录。文件与目录分用途授权。混合字体计划按每条任务解析字体，缓存包括实际字体内容指纹。
- sourceRoot 下的照片键使用统一匹配逻辑。斜杠方向、重复斜线、前导 ./ 和大小写差异不影响匹配。新增、删除和逐图选择均更新同一个映射。删除条目后清除对它的引用，保留其他器材指定和插图。
- gear 的 camera 或 filmStock 字段缺省时走自动识别，null 表示显式留空，字符串为已登记 ID。图片是透明 PNG 或无损 WebP。逐图指定优先于 EXIF、文件名、目录名。计划中启用 editorialGear 后布局仍受纸面可用空间约束。

```json
{
  "schemaVersion": "1.0",
  "sourceRoot": "./input",
  "gearAssets": {
    "studio-01": {
      "image": "./assets/body.png",
      "label": "示例机身",
      "models": ["Test Studio"],
      "stocks": []
    }
  },
  "photos": {
    "湖畔.jpg": {
      "workTitle": "Still Waters",
      "gear": {"camera": "studio-01", "filmStock": null},
      "abstract": {"image": "./assets/lake.png"}
    }
  }
}
```

桌面绑定插画时会补上 abstract.sourceSha256。上例省略了可选指纹，实际项目使用本张原图的 SHA-256。
