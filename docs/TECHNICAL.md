# 技术文档

本文档说明“番茄小说听书助手”的问题背景、核心原理、模块设计、关键边界处理、测试策略与维护方式。使用说明见 [README.md](../README.md)。

## 1. 背景与问题

番茄小说 PC 阅读页（`https://fanqienovel.com/reader/<itemId>`）会对正文做字体混淆：

- 页面文本节点中，一部分汉字被替换为 Unicode 私用区（PUA，`U+E000–U+F8FF`）码点，其余汉字、标点保持不变；
- 页面通过 `@font-face` 加载自定义字体子集，把 PUA 码点映射到真实汉字的字形上；
- 浏览器可以正常显示，但 DOM 中保存的是 PUA 码点。于是：
  - 复制、选中得到的文本包含乱码；
  - Edge 沉浸式阅读器、“朗读此页内容”和读屏软件读到的也是 PUA 码点，表现为乱码或漏读；
  - 页面 `<meta name="description">` 等位置同样含有 PUA 字符。

以本地保存的完整章节为例：正文 2065 字中有 923 处、228 个不同的 PUA 字符；页面字体 `DNMrHsV173Pd4pgy` 的文件地址带哈希 `dc027189e0ba4cd`。

## 2. 乱码还原原理

### 2.1 字体与参考字形

下载当前字体文件（`.otf`）后检查其元数据：

- 字体名：`SourceHanSansSC Normal`，版本 `Version 2.002;...`；
- 字体是思源黑体（Source Han Sans SC Normal）的子集，共 363 个字形（含 `.notdef`）；
- `cmap` 仅包含 362 个 PUA 码点（`U+E3E8–U+E55B`），没有任何非 PUA 映射；
- 字形轮廓与官方 `Source Han Sans 2.002R` TTC 中 SC Normal 字面完全一致。

因此可以用同版本官方字体做**字形轮廓精确匹配**，得到每个 PUA 码点对应的原始汉字：

1. 分别记录子集字体与参考字体每个字形的绘制指令（`moveTo` / `lineTo` / `curveTo` / `closePath`）及坐标，序列化后取 MD5；
2. 参考字体按字形签名建索引，并保留每个字形对应的 Unicode 码点；
3. 子集字体的 362 个字形逐个查表，全部命中；
4. 同一字形常对应多个 Unicode 码点（例如标准汉字与康熙部首、兼容表意文字、拉丁/希腊/西里尔形近字母），按优先级消歧：
   - `U+4E00–U+9FFF`（CJK 统一表意文字）优先；
   - 可打印 ASCII 次之（如字形 `7`、`9`、`D`）；
   - 其他字符再次。
5. 结果写入 `extension/font-map.js` 的 `CHARS` 表（362 条）。

示例映射：

| PUA 码点 | 还原字符 |
| --- | --- |
| `U+E3E8` | D |
| `U+E3E9` | 在 |
| `U+E3F1` | 4 |
| `U+E522` | 神 |
| `U+E54B` | 方 |
| `U+E55A` | 们 |

> 完整表见 `extension/font-map.js`；当前站点在多个章节、多本小说中复用同一字体文件与同一套映射。

### 2.2 为什么不能只替换显示而保留原字体

还原后的字符不在子集字体的 `cmap` 中，浏览器会按字体回退栈自动使用系统中的中文字体显示（页面原本的 `font-family` 栈已包含系统字体），因此无需移除页面样式，也不会破坏阅读页排版逻辑。还原是**原地修改文本节点**，所以：

- 页面可见文字正常；
- 复制/选中正常；
- Edge 阅读模式与朗读拿到的 DOM 文本正常；
- 阅读进度、翻章等页面自身逻辑仍由原 DOM 驱动。

扩展不解码 `<head>` 中的 `<meta>` 文本，也不改动脚本、样式内容。

## 3. 总体架构

```mermaid
flowchart LR
  Page[番茄小说阅读页 DOM] --> CS[content.js 启动入口]
  CS --> APP[app.js 编排层]
  APP --> DEC[decoder.js 解码与校验]
  Font[font-map.js 362 条映射 / 字体元信息] --> DEC
  DEC -->|通过校验后原地替换 PUA| Page
  APP --> UI[Shadow DOM 听书面板 + FAB]
  UI --> SP[speech.js Speaker 状态机]
  SP --> SYN[window.speechSynthesis]
  APP -->|读完自动点击 .chapter-btn.next| Page
  CSS[content.css 高亮样式] -.-> Page
```

Manifest V3 配置：

- `matches`：仅 `https://fanqienovel.com/reader/*`；
- `js`：`font-map.js` → `decoder.js` → `speech.js` → `app.js` → `content.js`；
- `css`：`content.css`；
- `run_at`：`document_idle`；
- 无 `permissions`、无 `host_permissions`、无后台脚本、无远程资源。

脚本均采用 UMD 风格：浏览器环境挂载到隔离世界的 `globalThis`（`FQFont` / `FQDecoder` / `FQSpeech` / `FQApp`），Node 测试环境通过 `module.exports` 直接加载同一份代码。

## 4. 模块详解

### 4.1 `font-map.js`

导出：

- `EXPECTED_FAMILY = 'DNMrHsV173Pd4pgy'`
- `FONT_HASH = 'dc027189e0ba4cd'`
- `CHARS`：冻结的 `{ [puaCodepoint]: char }`，共 362 项。

### 4.2 `decoder.js`

#### 文本解码

- `decodeTextWithStats(text, map)`：线性扫描字符串；遇到 PUA 码点查表，命中则替换并计入 `mapped`，未命中保留原字符并计入 `unknown`；完全不改动非 PUA 文本。`decodeText` 是其简写。
- `decodeElement(root, map)`：用 `TreeWalker` 遍历 `root` 下所有文本节点，跳过位于 `SCRIPT / STYLE / NOSCRIPT / TEXTAREA / TEMPLATE` 内以及自身 UI 宿主 `#fq-tts-root` 内的节点；仅当有映射命中时写回 `nodeValue`。对已解码内容幂等（第二次运行 `mapped = 0`）。

#### 字体校验（失败即暂停）

`collectReaderSnapshot(doc, { map, expectedFamily, expectedHash, win })` 是核心入口。字体校验有两个独立维度：

1. **字族（`detectReaderFont`）**：按顺序读取：
   1. `.muye-reader-content` 的 `getComputedStyle().fontFamily` 首项（正文元素实际生效的字体，最高优先级，避免旧 box 样式覆盖冲突信号）；
   2. `.muye-reader-box` 的计算字体；
   3. box / content 的内联 `style` 中 `font-family`；
   4. box 的 `font-<Family>` 类名。
   忽略 jsdom 的占位值 `depends on user agent`。规范化时去掉引号与空白。
2. **字体文件哈希（`detectFontHashes`）**：扫描页面 `<style>` 内所有 `@font-face` 块，匹配字族名一致的块，提取 `awesome-font/c/<hash>`（覆盖 `.woff2/.woff/.otf` 各 URL）；哈希转小写并去掉字重后缀 `-500/-700`（正则 `-\d+$`），返回去重集合。

校验决策（仅当待扫描根节点中存在 PUA 原始字符 `rawPua > 0` 时生效）：

| 条件 | `blocked` | 告警码 | 告警文案要点 |
| --- | --- | --- | --- |
| 计算字族与期望字族不同 | 是 | `font-changed` | 字体已更新（当前 `<family>`），暂停自动解码 |
| 字族一致，但任一 `@font-face` 哈希与期望不同 | 是 | `font-changed` | 字体文件已更新（`<hash>`），当前解码表可能失效 |
| 有 PUA，但无法确定当前正文字体 | 是 | `font-unverified` | 无法确认当前正文字体，暂停自动解码 |
| 有 PUA、字族一致，但未找到匹配字族的 `@font-face` 哈希 | 是 | `font-unverified` | 无法校验字体文件是否与解码表匹配 |
| 通过校验，但解码后仍有未映射的 PUA | 否 | `unknown-chars` | 发现 N 个未识别字符，部分内容可能未还原 |
| 通过校验且全部映射 | 否 | `null` | — |
| 无 PUA（站点不再混淆/或纯文本） | 否 | `null` | 不因字体不同而误报 |

被阻断时**不修改任何文本节点**，避免在映射失效时输出并朗读错误内容；`unknown` 记为 `rawPua`。校验通过后依次解码阅读框与导航区（取最外层根，避免重复计数）。

`collectReaderSnapshot` 返回：

```js
{
  hasContent, title, titleElement,
  paragraphs: [{ text, element }],
  items: [{ text: title, element: titleElement }, ...paragraphs],
  mapped, unknown, rawPua, charCount,
  fontFamily, fontHash, warning, blocked, signature
}
```

- 段落来自 `.muye-reader-content` 下的 `<p>`，跳过空节点；若无 `<p>`，退化为按换行切分 `textContent`；空白折叠、去零宽字符。
- 标题优先 `.muye-reader-title`，其次 `.muye-reader-nav-title`，再其次 `document.title`，默认 `未命名章节`。
- `signature` 为所有条目文本按行拼接，用于判断章节/内容文本是否变化；元素对象不参与签名（对应“同文本重渲染”单独处理）。

### 4.3 `speech.js`

#### 文本分段 `splitForSpeech(text, maxLen = 60)`

- 清理空白后，若长度不超过 `maxLen` 直接返回单段；
- 否则先按句末标点（`。！？!?；;…` 与换行）切句，并把后续标点与右引号/括号并入前句；
- 过长句子按逗号、顿号、冒号、破折号、空格等软断点切分（优先在后半段找断点），否则硬切；
- 长度上限默认 60 字（`MAX_CHUNK_LENGTH`）；`Speaker` 在构建批次时显式传入 `maxSegmentLength`（默认 4000 字，见下节）；切分不丢字符。

#### 中文音色筛选 `filterChineseVoices` / `voiceLabel`

- 识别 `lang` 以 `zh/cmn/yue` 开头，或名称包含 Chinese / 中文 / 普通话 / 粤语等的音色；
- 按 `voiceURI`（或名称）去重；
- 排序优先级：
  1. 地区：标准普通话（`zh`、`zh-CN`、`zh-Hans`、`cmn-Hans` 等）→ 大陆区域口音（`zh-CN-liaoning`、`zh-CN-shaanxi` 等）→ 港台/粤语等 → 其他；
  2. 名称含 `Natural` / `Online` 的自然音色优先；
  3. 本地音色优先于远程；
  4. 名称排序。
- `voiceLabel` 精简下拉标签：去掉 `Microsoft ` 前缀、` Online` 与末尾 `- Chinese (...)`，例如 `Microsoft 晓晓 Online (Natural) - Chinese (Mandarin, Simplified)` → `晓晓 (Natural) · zh-CN`。

#### `Speaker` 状态机

状态：`idle` / `playing` / `paused`，状态快照为 `{ status, index, total }`（`index` 始终是当前朗读的**页面段落下标**，由 `onboundary` 映射更新）。

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> playing: load(items) 后调用 play()
  playing --> paused: pause()
  paused --> playing: play() 从当前段切片续播
  playing --> idle: 最后批次读完 _complete() → onComplete()
  playing --> paused: onError(code) → onError()
  playing --> idle: load([]) / stop() / dispose()
```

关键设计：

- **整章合批（默认开启，单条上限 4000 字）**：`load()` 时先对每段调用 `splitForSpeech(paragraph, 4000)` 得到不超过 4000 字的句级分片，再把相邻分片贪心合并为 utterance 批次：
  - 每批文本长度 ≤ 4000 字；跨段合并时，若前文末尾不是停顿标点（`。！？!?；;…~～—`，忽略尾随引号/括号），自动补一个 `。` 作为停顿；
  - 每个批次记录 `marks: [{ paragraphIndex, offset }]`，即各段在合并文本中的起始字符偏移；
  - 番茄小说常见章节为 2000–3000 字（含标题与补入标点通常 ≤ 3100 字），因此**整章落入同一条 utterance，章内引擎边界数为 0**；仅当整章超过 4000 字（或单段超长）时才按句界拆成多条，并由 `onstart` 预取下一大段；
  - 为什么从 300 字放大到 4000 字：1.0.2 的 300 字合批虽然把 11 段真实片段合成 1 条，但 600 字 / 3 批即使**全部提前排队**在 Edge 159 自然音色下仍出现 5.95s 与 0.26s 的批边界停顿，说明引擎不会可靠地并行预合成排队中的下一条；而 2037 字整章作为单条 utterance 在 Edge 159 自然音色下可完整播完（2x 语速约 204 秒、1068 次 `onboundary`；1x 语速见 6.4 节），因此直接消除边界比预取更可靠；
  - 代价：首次 `play()` 需要等当前大段（整章）合成出开头音频后才 `onstart`，通常有数秒等待；暂停/跳段续播会从当前段切片（剩余部分可能仍有上千字），也有数秒合成等待。这是以“每次开始多等几秒”换“整章连续无停顿”的取舍；
  - 选项 `mergeParagraphs: false` 可退化为“段/分片一条 utterance”，用于对照测试或特殊环境。
- **段间停顿节奏（`softenIntraParagraphPauses`）**：Edge 自然音色会把连续标点、换行、空白与 SSML 标签统一归一化（`<break>` 甚至会被念出来），`speechSynthesis.pause()/resume()` 在自然音色下也不生效，因此无法在单条 utterance 内直接“加长”段间停顿。为满足“段间停顿略长于段内停顿”，只对送入 TTS 的文本做 1:1 软化：
  - 段内句号 `。`（后面还有正文）替换为分号 `；`；若句号紧跟右引号/右括号（如 `“你好。”他说。`），交换为 `”；`（`“你好”；他说。`）；
  - 段尾句号（其后仅剩引号/括号/空白）保持不变，段落之间仍以 `。` 连接；
  - 页面 DOM、显示文本、段落长度与 `marks` 偏移均不变（逐字符替换/交换），`onboundary` 映射与切片续播不受影响；`mergeParagraphs: false` 时不做软化。
  - 效果（Edge 159 实测）：自然音色段内句间词起点间隔约 1190ms → 约 870–900ms，段间仍约 1176–1198ms，段间比段内句间长约 **0.28s**；本地音色段内约 1000ms → 约 650–700ms，段间 1050ms，段间长约 **0.35–0.4s**。页面不变，仅 TTS 朗读时的段内句号停顿变短、段间相对更明显。
- **`onboundary` 段落映射**：`utterance.onboundary` 触发时，用 `event.charIndex` 查找 `marks` 中满足 `offset <= charIndex` 的最后一个段，更新 `_paragraphIndex` 并 `onChange`。这样一条长 utterance 连续朗读时，页面高亮、预览、进度仍能逐段推进（`app.js` 无需感知批处理）。若环境不触发 `onboundary`，整批期间高亮停在批首段，批结束时跳到下一批首段；朗读不受影响。
- **`onstart` 预取（lookahead）**：当前批次 `onstart` 触发时，`_queueLookahead` 立即创建下一批次的 utterance 并 `synth.speak()` 入队。批次之间的自然切换**不调用 `cancel()`、不经过 `defer`**；只有 `play()`、跳段、变速/换音色、`load()` 等显式新会话才 `cancel()` 后经可注入的 `defer`（生产 25ms，测试同步）发送当前批次。若环境未触发 `onstart`，`onend` 时补发下一批。
- **批内暂停/续播（从当前段切片）**：`pause()` 把 `onboundary` 得到的当前 `_paragraphIndex` 记为 `_pendingParagraph` 并清空队列；`play()` 按 `marks` 把当前批次从该段起点切片（同步调整 `marks` 偏移），只重播当前段起的剩余文本，而不是整批重播。`onerror` 同样保留当前段，供在线音色失败后切换到本地音色从当前段续读。
- **段级跳转与变速**：`next()` / `prev()` 通过 `_paragraphToBatch[]` 找到目标段所在批次并从目标段切片播放；暂停/空闲时只移动游标与高亮，不启动语音。`setRate` 钳制到 `[0.5, 2.5]`，非法值忽略；播放中从当前段重新开批并应用新参数，已预取批次随 `cancel()` 清除；`setVoice` 同理。
- **`runId` + token 守卫**：`onstart / onboundary / onend / onerror` 与延迟 `speak` 均校验 `runId`、当前状态、`!disposed` 与 `token.ended`；任何新会话都会使旧 token 失效，旧回调不会推进段落、触发完成或污染新队列。
- **错误分类**：`canceled` / `interrupted` 直接忽略；其余错误（如 `not-allowed`、`synthesis-failed`、`speak-failed`）先把 `_cursor` 与 `_pendingParagraph` 定位到当前段，再转 `paused`、清空预取并回调 `onError(code)`。
- **完成**：最后批次 `onend` → `_complete()` 清空队列、`index = 0`，先 `onChange(idle, 0)`，再 `onComplete()`；只有自然读完才会触发 `onComplete`，取消/停止/加载新内容不会触发。
- `load(paragraphs)` 接受字符串或 `{ text }`，裁剪空白并过滤空项，重建批次与 `_paragraphToBatch`；`dispose()` 释放并清空全部状态。

### 4.4 `app.js`（编排与 UI）

#### 挂载生命周期

1. 读取设置（`localStorage['fq-tts-settings-v1']`，默认 `{ rate: 1, voiceKey: '', autoNext: true }`，速率仅允许 `0.75/1/1.25/1.5/2`）；
2. 创建宿主 `<div id="fq-tts-root" data-open="false">`，以固定定位（右下角、`z-index: 2147483647`）追加到 `documentElement`，Shadow DOM `mode: 'open'` 隔离样式；
3. 用 `adoptedStyleSheets` 注入 CSS（不支持时回退 `<style>`）；静态模板只通过 `textContent` 写入页面文本，不将页面内容作为 HTML 注入；
4. 初始化 `Speaker`（仅当 `speechSynthesis.speak` 与 `SpeechSynthesisUtterance` 均可用），监听 `voiceschanged`，首次同步扫描 DOM；
5. 扫描结束后才挂载 `MutationObserver`，避免初次解码触发额外扫描。

#### 面板与交互

- **折叠态**：右下角渐变胶囊按钮“听书 / 听书中” + 呼吸点；若有告警，上方出现告警胶囊（点击直接展开面板）。
- **展开态**：372px 宽面板（`max-width: calc(100vw - 24px)`，`max-height: calc(100vh - 48px)` 可滚动）：标题、状态、段数/字数、进度条、当前段预览（最多 3 行）、告警框、上一段/播放暂停/下一段、语速/音色下拉、自动下一章开关、“正文已还原”状态点、提示行。
- 面板内部事件在 `.fq-wrap` 上阻止点击/指针/按键事件冒泡，避免触发宿主页面快捷键；`Esc` 收起。
- 播放按钮在与 `speechSynthesis` 交互前由真实用户点击触发；自动化测试使用 CDP 受信任鼠标事件，否则浏览器会以 `not-allowed` 拒绝。
- **合成中状态**：点击播放、暂停后继续、跳段或变速/换音色时，如果当前大段尚未开始发声，状态显示“正在合成语音…”；`Speaker` 的 `onStart` 回调在 `utterance.onstart` 时触发，状态切回“正在朗读 n / N”。暂停、出错、完成时清除该状态，避免整章大段首次合成等待时被误认为卡死。

#### 扫描状态机（`scanNow`）

每次扫描调用 `decoder.collectReaderSnapshot`，按以下优先级处理：

1. **无正文（`!hasContent`）**
   - 若此前正在播放，记录 `resumeWhenContentReturns = true`；
   - 清空 `currentItems`、`lastSignature`、高亮与揭示状态；
   - 若 `Speaker` 非空闲或仍有条目，调用 `speaker.load([])` 立即取消语音；
   - 刷新 UI 为“等待正文加载…”。
   - 正文重新出现时按“内容变化”路径加载；若此前在播放则自动从新内容开头继续播放。
2. **被字体校验阻断（`blocked`）**
   - 清除自动翻章等待与计时器、`resumeWhenContentReturns`；
   - 清空 `currentItems` 与签名，`speaker.load([])` 停止旧音频并清除高亮；
   - 无论文本签名是否变化都会执行，避免“字体已变化但签名未变，UI 显示已暂停而语音继续读”。
3. **文本签名变化（`contentChanged`）**
   - 记录 `wasPendingNext`、`shouldResume`，清除翻章计时器与 `pendingNextChapter`；
   - 更新 `lastSignature`、`currentItems`，重置揭示状态；
   - 计算 `shouldAutoPlay = items.length > 0 && (wasPendingNext || previousStatus === 'playing' || shouldResume)`；
   - `speaker.load(items.text)`；若应自动播放则 `speaker.play()`；
   - 若是自动翻章到达，清除“正在进入下一章…”提示。
4. **文本未变但元素已替换（`!sameItems`）**
   - SPA/React 可能用相同乱码标记重建 `.muye-reader-content`，解码后文本签名相同但段落 DOM 节点已是新对象；
   - 仅替换 `currentItems` 中的 `{ text, element }` 引用，不重载 `Speaker`、不打断播放；随后 `refreshUi` 会把高亮与滚动目标迁移到新节点。
5. 其余情况仅刷新 UI。

`scanNow` 由 `MutationObserver` 以 60ms 防抖调度。观察 `body` 的 `childList / subtree / characterData` 以及 `class/style` 属性；属性变化仅在目标匹配 `.muye-reader, .muye-reader-box, .muye-reader-content` 时触发扫描；位于 `#fq-tts-root` 内的变化忽略。自身写入的高亮类（位于 `<p>` / 标题上）不会引起重复扫描；一次解码写入触发的后续扫描因签名为幂等而不会重载播放器。

#### 高亮与滚动避让

- 当状态为 `playing` 或 `paused` 且正文未阻断时，给 `currentItems[index].element` 添加 `.fq-tts-current`；状态回到 `idle` 或被阻断时移除。
- 揭示（`scheduleReveal`）在状态/索引变化后延迟 30ms 合并执行，快速连续跳段只滚动一次到最终目标。
- 安全可视区：
  - `safeTop = 84`；
  - `safeBottom = innerHeight - 110`；若面板展开，再取 `min(safeBottom, panelRect.top - 24)`。
- 当前段不在安全区时调用 `scrollIntoView({ block: 'start', behavior: prefersReducedMotion ? 'auto' : 'smooth' })`；`content.css` 为 `.fq-tts-current` 设置 `scroll-margin-top: 88px`，因此目标段会停在顶部导航下方、面板上方。
- 展开面板时（从关闭到打开）会重置揭示状态，使正在朗读/暂停的段落如被面板挡住会立即重新避让。

#### 自动下一章

- 目标按钮：`.chapter-btn.next button`，回退 `.chapter-btn.next`；若 `disabled`、`aria-disabled="true"` 或含 `byte-btn-disabled` 则视为不可用。
- 自然读完后 `onComplete → handleComplete`：
  - `autoNext` 关闭：`finished = true`，显示“本章已读完”；
  - 开启且找到按钮：置 `pendingNextChapter = true`，启动 12 秒计时器，调用 `button.click()`，提示“正在进入下一章…”；
  - 新内容到达（签名变化）：`wasPendingNext` 使 `shouldAutoPlay` 为真，加载并自动朗读新章节，清除提示；
  - 定位不到按钮：提示“已读完本章，未找到下一章”；
  - 12 秒后签名未变（例如点击无效果/弹出登录或会员弹窗）：清除 pending 并提示“未能进入下一章，请手动翻章或检查登录/会员状态”。
- 翻章过程中正文短暂消失时，`pendingNextChapter` 与计时器保留；正文回来即自动续播。

#### 音色与在线音色自动降级

- 挂载时读取 `getVoices()`，过滤、排序并填充下拉；初始无音色时显示禁用的“系统默认语音”；`voiceschanged` 触发后重建列表并选中保存的音色（无保存或不存在时选排序后的首个音色并持久化）。
- 用户在播放中切换音色或语速：`Speaker` 以新设置从当前段切片重播；下拉值即时更新并写入 `localStorage`。
- 语音错误回调（`onError`）：
  - 若当前音色为远程（`localService === false`）且列表中存在本地中文音色：自动切换到该本地音色，更新下拉与设置，`speaker.play()` 从当前段续读，提示“在线音色合成失败，已自动切换为本地音色 …”；
  - 若当前已是本地音色或无可用本地音色：保持暂停并提示“朗读失败（code），请重试或切换音色”，不会无限重试。

#### 设置与销毁

- `localStorage` 访问均包在 `try/catch` 中，隐私模式或禁用存储时回退默认值。
- `destroy()` 依次清理：扫描/翻章/提示/揭示计时器、`MutationObserver`、全部事件监听、`Speaker.dispose()`、高亮类、UI 宿主节点。

### 4.5 `content.js` 与 `content.css`

- `content.js` 做单例保护（`globalThis.__fqTtsMounted`），调用 `FQApp.mount(document, window, { font, decoder, speech })`，初始化异常时重置标记并用 `console.error` 输出。
- `content.css` 仅定义 `.fq-tts-current`：半透明暖色背景、左侧强调竖线、圆角、`box-decoration-break: clone`、`scroll-margin-top: 88px` / `scroll-margin-bottom: 140px`，并在 `prefers-reduced-motion` 下关闭过渡。使用 `!important` 以覆盖阅读页段落与标题自身背景。

## 5. 隐私与权限模型

| 项目 | 实现 |
| --- | --- |
| Manifest 权限 | 无 `permissions`、无 `host_permissions`、无 `background`、无 `action` |
| 注入范围 | 仅 `https://fanqienovel.com/reader/*` 主文档 |
| 网络访问 | 无 `fetch` / `XMLHttpRequest` / `sendBeacon`；不引用远程 URL |
| Cookie | 不访问 `document.cookie` / `chrome.cookies` / `browser.cookies` |
| 远程代码 | 无；所有脚本随扩展打包 |
| 持久化 | 仅站点 `localStorage` 的 `fq-tts-settings-v1`（语速、音色 key、自动连播布尔值） |
| 会员/登录 | 不调用章节接口、不读取/导出凭证、不绕过任何付费限制；只处理当前页面已显示的 DOM |

`tests/extension-package.test.js` 会解析 `manifest.json` 校验上述打包约束，对每个内容脚本做语法解析并断言不含网络 API、Cookie 访问与 `http(s)://` 远程地址。

## 6. 测试策略与验证结果

### 6.1 自动化测试布局

| 测试文件 | 覆盖范围 |
| --- | --- |
| `tests/font-map.test.js` | 362 条映射完整性、键范围、单字符/非 PUA 值、代表映射 |
| `tests/decoder.test.js` | 文本解码与统计、跳过脚本/样式/自身 UI、计算字体优先级与类名回退、真实整章回归（可选）、合成多段章节、未知字符、字体名变化、字体哈希与多字重、信号缺失/冲突 fail-closed、无内容、签名变化 |
| `tests/speech.test.js` | 分段（句末/逗号/硬切/无丢字）、中文音色过滤排序与标签、`Speaker` 加载/播放/推进/完成/暂停恢复/边界跳段/变速换音色/长段分片/播放中重载/过期错误/失败暂停/停止释放、整章合批（默认 ≤4000 字/补停顿标点/超限分批预取/合成中 onStart）、段内句号软化（含引号内 `”；` 与段尾保留）、`onboundary` 段落映射、批内暂停/跳段/变速/出错从当前段切片续播 |
| `tests/app.test.js` | Shadow DOM 面板开关、解码结果、真实段落朗读与高亮（含合批内边界推进）、暂停恢复、上下段、滚动避让与快速跳段合并、设置读写、异步音色、自动下一章、手动翻章（播放中续播/暂停不续播）、字体变化/哈希缺失/未知字符 UI、播放中文档变化（签名不变阻断、内容消失与恢复）、同文本重渲染引用更新、在线音色失败自动降级、无语音降级、销毁清理 |
| `tests/extension-package.test.js` | manifest 约束、引用文件存在性、脚本语法、无网络/Cookie/远程端点 |

测试使用真实 DOM 解析（jsdom）与真实解码/编排代码；仅对 Web Speech API 使用可控的 `FakeSynth` / `FakeUtterance`，以便精确触发 `onend` / `onerror`、断言播放顺序、语速、音色与取消行为。

### 6.2 运行结果

- 仓库带夹具测试（不依赖 `HTML.txt`）：**63 通过、1 跳过**（跳过项为需要本地真实页面的整章回归）。
- 本地存在 `HTML.txt`（根目录或 `novel_txt/HTML.txt`）：**64 通过、0 跳过**。
- Windows `cmd` 与 Git Bash 下 `npm test` 均通过。

### 6.3 真实 Edge 回归（开发期执行）

在 Windows、Edge `159.0.4402.78` 下，用临时用户目录加载解压缩扩展：

1. **直播页**（未登录仅渲染预览）：
   - 预览正文 162 字全部还原，PUA 残留 0；
   - 面板显示 `第 1608章 勇者降临！`、`6 段 · 162 字`、无告警；
   - 系统共返回 324 个音色，其中 17 个中文音色，默认选中 `晓晓 (Natural) · zh-CN`；
   - CDP 真实鼠标点击“听书”→展开面板→播放：`speechSynthesis.speaking === true`，状态“正在朗读 1 / 7”，标题高亮；再次点击暂停：状态“已暂停 · 1 / 7”，`speaking === false`，高亮保留。
2. **完整章节夹具**（由本地 `HTML.txt` 阅读区 DOM + 真实 `@font-face` 样式构造，共 75 段 / 2065 字，并模拟点击“下一章”替换为第 1609 章预览）：
   - 初始 `puaLeft = 0`、`textLen = 2065`、`75 段 · 2065 字`，无告警；
   - 播放标题、跳段到第 20 段后当前段 `top = 88`、面板 `top = 402`，完全不被面板遮挡；
   - 跳至最后一段（76/76）等待自然读完后自动进入第 1609 章，新章节 162 字全部还原并自动开始朗读；
   - 全程 `Runtime.exceptionThrown` 数为 0。
3. **未自动化项**：Edge 内置沉浸式阅读器 / “朗读此页内容”的界面与音色由浏览器 UI 控制，未被脚本驱动；已验证其读取的 DOM 文本层已为正常中文，安装后需人工点一次确认发音。验证用临时脚本与本地页面未随仓库分发。

### 6.4 段间延迟回归测量（Edge 159，开发机）

在本地页面直接加载 `extension/speech.js`，包装 `speechSynthesis.speak/cancel`，记录 `onstart / onend / onboundary` 时间戳、utterance 数量与段落进度。在线自然音色受 Edge 服务负载影响存在波动，以下为开发机多次测量的典型值。

**（1）3 段 × 约 20 字，每段一条 utterance（1.0.0 → 1.0.1）**

| 版本 / 音色 | 段间静音间隔 | `cancel()` 次数（加载 + 播放 + 段间） |
| --- | --- | --- |
| 1.0.0，`晓晓 (Natural)` | 约 202–217ms（服务繁忙时同调度 `cancel` 冷启动实测可达 2.0–3.6s） | 4 |
| 1.0.1，`晓晓 (Natural)` | 约 142–162ms | 2（仅 `load` 与首次 `play`） |
| 1.0.0 同调度场景，本地 `Huihui` | 约 49–64ms | 4 |
| 1.0.1，本地 `Huihui` | 约 26–29ms | 2 |

**（2）`HTML2.txt` 第 1609 章真实片段（含“我也要去。”“来吧。”“吼吼~”与技能说明；11 段 / 280 字）**

| 版本 / 音色 | utterance 数 | 引擎边界静音 | 页面进度 |
| --- | --- | --- | --- |
| 1.0.1，`晓晓 (Natural)` | 11（每段一条） | 10 个边界，每个约 165–268ms（15 段 / 433 字样本实测 171–268ms） | 每段边界更新 |
| 1.0.1，本地 `Huihui` | 11 | 10 个边界，每个约 21–32ms | 每段边界更新 |
| 1.0.2，`晓晓 (Natural)`（合批 ≤300 字） | 1 | 0（57.1 秒连续读完） | `onboundary` 0→1→…→10 |
| 1.0.2，本地 `Huihui`（合批 ≤300 字） | 1 | 0 | `onboundary` 0→1→…→10 |

**（3）1.0.2 的 300 字上限与遗留问题**

- 300 字单条：`晓晓 (Natural)` `onstart → onend` 约 62.9 秒，159 次 `onboundary`；本地 `Huihui` 约 78.3 秒，188 次 `onboundary`；两者均完整播完、无截断。
- 500 字单条：`晓晓 (Natural)` 在 90 秒测试窗口内尚未结束（已产生 218 次 `onboundary`，按语速估算总时长超过 100 秒），当时出于保守把 1.0.2 上限设为 300 字。
- 1.0.2 在 300 字合批下仍有章内批边界：600 字 / 3 批（272 / 298 / 30 字）在 `晓晓` 下实测批间停顿 **5946ms 与 264ms**；并且即使把 3 条 utterance 在开始时**一次性全部 `speak()` 排队**，第一处边界仍停顿 5946ms。这说明 Web Speech API 的“排队”并不保证引擎会提前合成好下一条，只要存在批边界，在线自然音色就有秒级停顿风险。

**（4）1.0.3 整章单条 utterance 实测（`HTML3.txt` 第 1610 章，78 段 / 2037 字）**

| 场景 | 结果 |
| --- | --- |
| 整章 2037 字单条，`晓晓 (Natural)`，2x 语速 | `start 3.5s → end 207.7s`（约 204 秒音频），1068 次 `onboundary`，完整结束、0 空档 |
| 整章 2037 字单条，`晓晓 (Natural)`，1x 默认语速 | `start 9.4s → end 419.6s`（约 410 秒音频），1004 次 `onboundary`，完整结束、0 空档 |
| 300 字单条（1.0.2 基线） | `晓晓` 约 63 秒、本地 `Huihui` 约 78 秒完整结束 |

**（5）1.0.4 段落停顿节奏实测（`晓晓 (Natural)` 1x / 本地 `Huihui` 1x）**

- 标点停顿基线（重复词“测试”的相邻词起点间隔，Natural）：顿号 749ms、冒号 783ms、破折号 784ms、省略号 799ms、逗号 846ms、分号 918ms、感叹号 1143ms、句号 1150ms、问号 1207ms。间隔包含“测试”词本身时长（约 750ms），差异即相对停顿：句号比逗号多约 300ms、比分号多约 230ms。
- 对称两句段落测试 `第一段第一句。第一段第二句。第二段第一句。第二段第二句。`：Natural 段内词起点间隔约 1148–1192ms、段间约 1180–1201ms（基本相同）；Huihui 段内约 1000ms、段间约 1050ms。
- 尝试并否决的“加长段间停顿”方法：
  - 连续句号 `。。`、`。……`、`。——`、`。！？`、半角/全角句点、换行/双换行、全角空格、零宽字符、NBSP、U+2028/2029、Hangul filler、Braille blank 等均被 Natural 音色归一化为同一个句号停顿，段间间隔保持约 1180ms；
  - SSML `<break time="…"/>`（带或不带 `<speak>` 根节点）被当作普通文字朗读；
  - `speechSynthesis.pause()/resume()` 在 Natural 音色下 `paused` 始终为 false，在 Huihui 下也未延长总时长；
  - 拆成独立 utterance 并预排队仍存在 0.3–6s 的不可控边界（见 1.0.2 测量）。
- 软化后（1.0.4，段内 `。`→`；`、引号内交换为 `”；`、段尾保留 `。`）：Natural 段内约 870–900ms、段间约 1176ms，**段间比段内句间长约 0.28–0.3s**；Huihui 段内约 650–700ms、段间约 1050ms，**段间比段内长约 0.35–0.4s**。

结论：1.0.1 已去掉 `cancel` 冷启动，但自然音色在每条 utterance 边界仍有约 0.15–0.27s 固定停顿，且在线服务在批边界偶发数百毫秒到数秒停顿；1.0.2 把 2000 字章节压缩到约 7 条 utterance，仍剩 6 个有风险的边界；1.0.3 将单条上限放大到 4000 字，使 2000–3000 字的常见章节整章合并为 **1 条 utterance**，章内边界为 0，`onboundary` 仍逐段推进高亮/预览/进度。代价是整章较大，首次播放（或暂停/跳段后续播）需等待数秒合成首句：实测 1x 约 9.4 秒、2x 约 3.5 秒，因此界面对“已发起播放但尚未 `onstart`”显示“正在合成语音…”。1.0.4 在这条整章 utterance 内进一步软化段内句号，使段间停顿稳定地比段内句间停顿长约 0.28–0.4s。在线自然音色的合成启动时间仍随 Edge 在线语音服务波动；超过 4000 字的长章才拆分为多条并预取下一大段。

## 7. 维护指南

### 7.1 何时需要更新映射

出现以下任一情况说明站点字体轮换，扩展会暂停解码并显示告警：

- 字体名不再是 `DNMrHsV173Pd4pgy`；
- `@font-face` 的文件哈希不再是 `dc027189e0ba4cd`（含各字重）；
- 通过校验但出现“发现 N 个未识别字符”。

### 7.2 更新步骤

1. 在阅读页保存/下载当前字体（`.otf` 最适合，其次 `.woff`），记录当前字族名与字体文件哈希；
2. 准备同版本参考字体（当前为 `Source Han Sans SC Normal`，版本 `Version 2.002`，来自 Adobe Source Han Sans `2.002R` 发布包）；
3. 用 `fontTools` 以第 2.1 节的方法做字形签名匹配，得到新的 `PUA → 字符` 表（注意多码点同形字的优先级）；
4. 更新 `extension/font-map.js` 中的 `EXPECTED_FAMILY`、`FONT_HASH` 与 `CHARS`；
5. 更新测试中的示例映射、字体哈希与 fixture 中的 `@font-face` 声明；
6. 运行 `npm test`，并在真实 Edge 中用完整章节做一次端到端验证。

### 7.3 后续演进建议

- **动态字体解码（v2）**：内容脚本获取当前字体文件（优先 `.otf`）并解析 CFF 字形轮廓，与随扩展打包的参考字形指纹库比对，从而在字体轮换后无需发版即可还原；需要引入轻量 OTF 解析库或自研 Type2 charstring 解析，并仍保留 fail-closed 校验。
- **更多页面形态**：目前按 `.muye-reader-box` / `.muye-reader-content` / `.chapter-btn.next button` 定位；若站点改版，可扩展选择器并补充对应 fixture 测试。
- **主题适配**：面板当前固定深色主题；如需跟随阅读页明暗主题，可读取 `muye-data-theme` 或 `prefers-color-scheme` 切换 Shadow DOM 内的 CSS 变量。

## 8. 已知限制

- 仅支持当前已覆盖的静态映射；字体变化后需按 7.2 节更新，扩展不会冒险解错。
- 自动下一章依赖页面现有按钮结构；失败时仅在约 12 秒后提示，不自动重试。
- 兜底朗读依赖系统安装的 `speechSynthesis` 音色；在线自然音色需要网络与 Edge 在线语音服务，失败时自动降级到本地音色（音质取决于本机可用音色）。
- 未登录或无权阅读的章节只能还原页面实际渲染的预览文本，不提供解锁能力。
- 目前仅针对 PC Edge/Chromium Manifest V3 验证；其他 Chromium 浏览器理论可用但未专门验证。
- `HTML.txt` 等含个人信息与小说正文的本地抓取文件不入库；公开仓库的整章回归依赖合成夹具，真实整章测试在本地文件存在时自动启用。

## 9. 版本记录

- **1.0.4**
  - 调整段落停顿节奏：新增 `softenIntraParagraphPauses`，在送入 TTS 的文本中把段内句号软化为分号（引号内交换为 `”；`，段尾句号保留），页面 DOM 与显示文字不变；
  - 自然音色段间停顿比段内句间停顿长约 0.28–0.3s，本地音色约 0.35–0.4s，避免拆分成独立 utterance 带来的秒级边界停顿；
  - 新增 1 项测试（共 64 项），补充标点停顿测量与被否决方案记录。
- **1.0.3**
  - 彻底消除章内批边界：`Speaker` 单条合批上限由 300 字放大到 **4000 字**，2000–3000 字的常见章节整章合并为 1 条 utterance；实测 `HTML3.txt` 第 1610 章 2037 字在自然音色 1x（约 410 秒）与 2x（约 204 秒）下均完整播完、0 空档、`onboundary` 约千次；
  - 新增 `Speaker.onStart` 与面板“正在合成语音…”状态，覆盖整章首次合成等待（实测 1x 约 9.4 秒、2x 约 3.5 秒）；
  - 保留 `onboundary` 逐段高亮/进度与从当前段切片续播；新增 2 项测试（共 63 项），补充 1.0.2 边界停顿与 1.0.3 整章实测数据。
- **1.0.2**
  - 修复“部分段落延迟感仍强”：`Speaker` 改为**跨段合批（≤300 字）+ `onboundary` 段落映射**，连续短对白、技能说明与相邻段落合并为同一条 utterance，减少约 90% 的引擎边界；
  - 批内暂停、出错、上下段、变速/换音色均从当前段切片续播，保持逐段高亮/预览/进度；
  - 新增 7 项批处理/边界/切片测试（共 61 项），补充真实第 1609 章片段的 Edge 延迟测量。
- **1.0.1**
  - 修复段间朗读延迟：`Speaker` 改用预展开分片队列 + `onstart` 预取下一分片/下一段，自然段间不再 `cancel()` 与 25ms 延时冷启动；
  - 暂停/跳段/变速/换音色/重载仍完整清空预取并隔离过期回调；
  - 新增 3 项流水线测试（共 54 项），补充真实 Edge 段间延迟测量记录。
- **1.0.0**
  - 完成字体映射与 fail-closed 字体校验；
  - 原地 DOM 文本还原与 SPA 监听；
  - Shadow DOM 听书兜底面板（播放控制、音色/语速、自动连播、高亮避让、在线音色降级、设置持久化）；
  - 51 项自动化测试与 Windows Edge 实机回归。
