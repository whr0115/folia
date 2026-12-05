# Folia 源码改动包（0.7.29.1 源码基线）

本包按最初那份 P0 / P1 规格落地，全部是**源码级改动**，直接覆盖到
`Folia-CE/folia-sonnet` 仓库（tag 0.7.29.1）根目录即可。

```
覆盖包/
├── changed/      <- 改动后 / 新增的完整文件，覆盖到仓库根目录
├── original/     <- 对应原文件，便于 diff 与回退
├── 删除清单.txt   <- P0-1 要从仓库里删掉的路径
├── 自测结果.txt   <- 本机静态检查记录
└── README.md
```

用法：把 `changed/` 里的文件按原路径覆盖 -> 按 `删除清单.txt` 删文件 ->
交给打包的 AI 跑 `npm install && npx cap sync android && ./gradlew assembleRelease`。
`original/` 不参与构建。

## 改动清单

### P0-1 模组功能块整体移除（收益最大）
- `MainActivity.kt`：删 `FoliaModsPlugin` 注册、`bridgeBuilder.setRouteProcessor` 整段；
  运行时整体不启动 Node，没有「首帧后空闲启动」「首次打开再起」这类折中。
- `android/app/build.gradle`：删 Node 的 `externalNativeBuild / cmake` 两段，不再编
  `libfolia-node-native.so`。
- `vite.config.ts`：删 `modExport` 构建入口。
- `src/index.tsx` / `src/bootstrap.tsx`：摘掉安卓模组桥、模组启动链与那 1500ms 首屏等待。
- `src/components/visualizer/registry.tsx`：模组运行时贡献通道改为拒绝一切新增。
- `src/i18n/localeLoaders.ts`：加载文案时摘除模组相关键。
- 其余 so / assets / 源码目录见 `删除清单.txt`（48MB libnode + 53MB 内置模组）。

### P0-2 i18n 按语言动态加载
- 新增 `src/i18n/localeLoaders.ts`：五套文案各走一个 `import()`，惰性加载 + 缓存；
  zh-TW 仍是原来的虚拟模块。
- `src/i18n/config.ts`：删五条静态 import；`resources` 先空着，由 `i18nReady` 只加载
  「当前语言 + 英文回退」两套并 `addResourceBundle`；`flattenLocale(zhCN)` 改成
  `getZhFallbacks()`，用到才 flatten。
- 语言列表（`en / zh-CN / zh-TW / in / vi`）、`fallbackLng: 'en'`、`supportedLngs`、
  系统语言判定、切换行为、缺省回退结果全部保持原值。
- 新增 `i18nReady`，`bootstrap.tsx` 在撤首屏遮罩前等它。

### P0-3 release 关闭调试
- `MainActivity.kt`：`setWebContentsDebuggingEnabled(BuildConfig.DEBUG)`，release 变体
  V8 inspector 不常驻，`chrome://inspect` 不可见。
- `capacitor.config.ts`：`loggingBehavior: 'debug'` -> `'none'`（官方合法取值
  `none / debug / production`），release 不再把 console 全量走桥。
- release 关调试由 `BuildConfig.DEBUG` + `loggingBehavior: 'none'` 完成；**不再使用
  `esbuild.drop`**（Vite 8 走 oxc，仓库未装 esbuild 包，设置它会让 worker 打包直接失败）。

### P0-4 样式 / 调参实现 lazy
- 新增 `src/components/visualizer/visualizerMeta.ts`：从 21 个 `entry.tsx` 自动提取的
  纯元数据（mode / order / labelKey / labelFallback / previewSeed / previewStartOffset /
  command / beatEffects / 各类布尔标记）；`beatEffects` 的 id 已展开成字符串字面量，
  不会把 beatEffects 模块拉回 bootstrap。
- `visualizer/registry.tsx`：`import.meta.glob('./*/entry.tsx', { eager: true })` ->
  不带 eager；`ensureVisualizerLoaded(mode)` 切样式时加载实现并合并函数字段，
  `render` 用 `React.lazy` 占位（调用方本来就有 Suspense 边界）；同步查询全部走元数据。
- 新增 `src/library/suiteMeta.ts` + `library/registry.ts` 改为 lazy glob，四套 suite 的
  manifest 后台并行加载，加载完成前同步解析回退默认 suite；导出 `librarySuitesReady`
  供 bootstrap 等待。
- `tuningRegistry.ts`：背景调参 / 背景设置分片改 lazy + 静态元数据兜底。
  注意：13 个 `./*/tuning.ts` 主体**保留 eager**：它们的 `storage.read / merge / reset`
  是 store 启动时恢复用户数据的同步实现，改 lazy 会破坏「数据读写结果保持不变」。
  这一项的收益由前两个大头承担，详见下方「需要核对的点」。
- 三个 meta 文件可用 `tools/genLazyRegistryMeta.mjs` 的字段白名单重新生成（新增样式时）。

### P1-1 分辨率
- `src/utils/renderPixelRatio.ts`：`installRenderPixelRatioLimit()` 在「没存过档位且是
  Android」时落到 `DEFAULT_RENDER_PIXEL_RATIO = 1`；用户存过任何档位（含 `off`）一律照旧。
- `src/components/scenes/kit/threeStage.ts`：`antialias` 在 Android 默认 `false`，
  显式传参仍照常生效。
- `public/runtime-config.js`：同步 ES5 脚本，只在从没存过时补写 `render_pixel_ratio=1`、
  `visualizer_frame_rate=30`，作为旧数据兜底。
- 不做动态分辨率升降，设置项全部可选值与手动调高行为不变。

### P1-2 帧率
- `src/utils/frameRateLimiter.ts`：`MOBILE_DEFAULT_FRAME_RATE` 60 -> 30。
- `createFrameRateLimitedRaf` 新增滞回：连续 12 个放行帧明显超时 -> 降到 24；
  连续稳定 4 秒 -> 回 30；**永不回弹到 60**。只在「没存过设置、默认落到 30」时启用，
  用户手动改档（含调高到 60/90/120/off）立刻退出自适应并照常生效。
- 分辨率 / dpr 不参与掉帧判定。`VISUALIZER_FRAME_RATE_OPTIONS` 仍是 `[30,60,90,120]`。

### 额外性能优化（不改功能集合）
- `vite.config.ts`：`target: 'es2018'`、`cssTarget: 'chrome61'`、`sourcemap: false`、
  `minify: 'esbuild'`、`modulePreload.polyfill`、`chunkSizeWarningLimit: 700`。
- `MainActivity.kt`：`setOffscreenPreRaster(false)`，老 GPU 少留一层合成缓冲。
- 启动链去掉模组等待，首屏只解析 2 套文案 + 当前样式实现，其余全切成 lazy chunk。

### WebView 版本低于 100 的修复
原来 `WebViewUpgrade.kt` 把门槛钉在 `MIN_CHROMIUM_MAJOR = 100`，低版本弹升级框 /
开屏白屏，原因是 `esnext` 产物（顶层 await、`??=`）+ `Intl.Segmenter`(87) +
`AbortSignal.timeout`(103) + CSS `:has()`(105)。三处一起改：
1. `WebViewUpgrade.kt`：门槛 100 -> **87**，并更新依据注释；87~99 不再被拦在门外。
2. `vite.config.ts`：语法降到 es2018 / chrome61，esbuild 转译掉新语法。
3. `index.html`：新增**同步 ES5 内联兜底脚本**（早于 module bundle），补齐
   `Promise.allSettled / Array.at / String.replaceAll / Object.hasOwn / fromEntries /
   structuredClone / queueMicrotask / requestIdleCallback / AbortSignal.timeout /
   Intl.Segmenter 降级`；并挂 `error` / `unhandledrejection` 把白屏换成
   「系统 WebView 版本偏低，已启用兼容模式」的加载态提示；`nomodule` 也有兜底。
4. 新增 `src/utils/webViewCompat.ts`：`index.tsx` 第一行的副作用 import，给 module
   内部再补一遍同样的 API（含 `ResizeObserver` / `IntersectionObserver` 空实现兜底）。
5. `public/runtime-config.js` 与内联脚本全程 ES5，老引擎能直接解析。

## 静态自测结果
见 `自测结果.txt`。本机做的是语法 / 结构 / 断言级检查：JSON 与 JS 语法、
Kotlin/Gradle 括号配对、TS 括号与 import 结构、关键常量断言、changed 与 original
文件一一对应、删除路径与源码树逐条比对。
**没有真机与 Gradle/npm 构建环境**，冷启动耗时、常驻内存、APK 体积、
chrome://inspect、五套语言与全部样式逐一切换这些需要打包后在设备上验。

## 需要打包的 AI 核对的点（如实说明）
1. 删掉 `src/mods/` 后，可能有残留 `from '.../mods/...'` import，按 `删除清单.txt`
   第四节摘掉即可，都是模组 UI 入口，不属于要保留的功能集合。
2. `library/registry.ts` 的 lazy 索引在加载完成前用同步兜底（回退默认 suite、组件空占位），
   `bootstrap.tsx` 已等 `librarySuitesReady`，正常只有几十毫秒窗口；若首屏仍闪一下空，
   把 `librarySuitesReady` 的 await 提前到 `renderOnce()` 之前即可。
3. `tuningRegistry.ts` 主体保留 eager，理由见上；这是「功能集合 / 数据读写结果不变」
   优先于拆包收益的取舍，不是漏改。
4. `visualizerMeta.ts` 的 `glyph`（JSX 图标）来自 lazy 实现，加载完成前样式选择器显示
   通用图标；样式清单、顺序、默认参数、命令、拍点效果均已在元数据里，不受影响。
5. 设置项旁「默认 1×（省电）」这行 UI 文案本包未改（未拿到对应设置面板文件）。
6. 构建修复记录：`vite.config.ts` 不再设置 `esbuild` 选项与 `minify: 'esbuild'`；
   `tuningRegistry.ts` 的块注释改为行注释（`./*/tuning.ts` 里的 `*/` 会提前闭合注释）。

## 推送到 GitHub

包内附 `push_to_github.py`：把本目录内容一次性推到 `whr0115/folia`
（仓库不存在就新建；存在则清空根目录后替换，保留 commit 历史可回滚）。

```bash
export GH_TOKEN='有写权限的 token'
python3 push_to_github.py
# 可选：--owner xxx --repo yyy --private --source /path/to/包
```

token 需要 **Contents: Read and write**（classic PAT 勾 `repo` 最省事）；
只读 token 会在 `PUT /contents` 与 `git push` 上返回 403。脚本用
`http.extraheader` 传凭证，token 不出现在 URL 或日志里。
