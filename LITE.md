# lite-extreme 极限精简分支

从 `main` 的 `ca23b21d` 拉出，**不影响 main 与 v0.7.29.12 Release**。

## 目标口径

只留最基础的功能：界面 + 基础播放 + 歌词；保留状态栏/悬浮歌词、主页面配置（含四语言）、AI 接入，
以及最小播放骨架（前台服务、Capacitor 桥、MediaSession、唤醒锁、被杀恢复与状态栏歌词心跳）。
其余连接与集成、特效、三维主题、模组、云缓存服务器、歌曲宝、多端互控一律裁掉。

## 本轮（阶段一）已删

- 整屏三维主题资源 `public/rhinelab/`、内置模组 `public/mods/`、示范模组 `mods/`
- 测试 `test/`、文档 `docs/`、开发探针与性能实验 `dev/probes|perf|folium|mcp|dedicatus|*-wgsl/`
- 桌面端 `electron/`、`packaging/`、`build/`、`api/`、`api-ts/`、`worker/`、`deploy/`、`sync-server/`、`ci/`、`tools/`、`skills/`
- `.github/`（工作流本就全部停用）、`img/`、`assets/`、`.persist/`、`.uploads/`
- 多入口 HTML：`stage-client.html`（多端互控）、`mod-export.html`（模组导出）、
  `dev-probe.html`、`qq-diag.html`、`public/folia-remote.html`
- Playwright/Vitest/eslint/vercel/wrangler 等配置与贡献者文档若干

`vite.config.ts` 的 `rollupOptions.input` 同步收成 `main` + `wallpaper` 两项；
`package.json` 的 `build` 去掉已删的 `build:vercel-api`，直接 `vite build`。

## 刻意保留的（别误删）

- **启动日志屏（最高优先级，禁止任何阶段裁掉）**：`index.html` 内联 ES5 兜底与启动日志屏、
  `src/bootstrap.tsx` 的启动日志/挂载进度、`src/components/AppSplashGate.tsx`、
  `src/utils/webViewCompat.ts` 的旧 WebView API 补齐，以及右下角「日志 v6」入口。
  老 WebView 黑屏全靠这一屏逐行定位，删了等于失去唯一诊断手段。
- **4 个被静态 import 的资源**（`7ce0985` 曾误删，已在后续提交补回）：
  `assets/placeholder_cover.webp`、`assets/placeholder_cover-2.webp`（`src/components/visualizer/PreviewPlaceholder.ts`）、
  `build/miao.png`（`src/components/modal/SettingsModal.tsx`）、
  `electron/modSystem/foliumShared.json`（`src/mods/folium/shared.ts`）。
  顶层 `assets/`、`build/`、`electron/` 其余文件可删，这 4 个不行，删了 `vite build` 直接报 "Could not resolve"。
  注意 `src/assets/providers/` 是 `src/` 下的目录，与顶层 `assets/` 不是同一个，一直保留。
- `dev/pinyin`、`dev/i18n`、`dev/icuFolia`、`dev/nebbia`、`dev/build`、`dev/coven`：`vite.config.ts` 的插件与构建身份依赖
- `public/folia-cover-sw.js`、`public/runtime-config.js`、`public/icon.svg`：构建期读取/入口引用
- `scripts/`、`shared/`、`packages/`、`native/`、`src/`、`android/`：源码与安卓容器
- `wallpaper.html` + `src/entries/wallpaperSurface.ts`：原生桌面歌词壁纸那层 WebView，属于"悬浮歌词"

## 阶段二待办（本轮未做，别假装已删）

`src/` 内仍留有莱茵生命宿主、模组市场/社区分区、可视化与特效、双云缓存、歌曲宝、多端互控的**源码文件**。
它们被静态 import 网密集引用，直接删文件会留悬空 import 导致构建失败；本阶段只断掉对应构建入口与静态资源，
需按真机 `vite build` 报错逐个清引用，分多次提交、每次留回滚点。

## 阶段三：瘦身（0.7.29.16）

在「主要内容不变」的前提下继续砍 APK 体积（原包 153.8MB）：

- **模型改按需下载**：`assets/models/*.onnx` 不再随包（省约 92MB）。`AutomixModels.ensureLocal`
  首次用到时从镜像下载到私有目录并校验字节数/sha256（beat_this 走 hf-mirror / huggingface，
  scnet 走 `yue784/folia-models`）；`scripts/fetchAndroidModels.mjs` 与 Gradle 的
  `verifyAutomixModels` 硬校验一并移除，`cap:sync:android` 不再预取权重。
- **移除模组 Node 运行时**：删掉 `android/app/src/main/cpp/`（含 `libnode.so` 与 JNI 源码）、
  `assets/folia-node/`、Kotlin/Java 的 `mods/` 包与 `FoliaModsPlugin`/`ModRouteProcessor` 注册、
  `installAndroidModsBridge()` 调用，以及 build.gradle 里的 CMake `externalNativeBuild`。
- **移除 FFmpeg 与冗余资源**：去掉 `ffmpeg-kit-full` 依赖（5 个原生 so 不再打包）；
  删掉 `en.ts` / `in.ts` / `vi.ts` 三套语言包（界面语言只剩 zh-CN / zh-TW）；
  移除 icu-folia 的 jieba 词典/HMM 虚拟模块（中文分词退回 ICU 自带词典，日文仍用 BudouX）；
  删掉 `public/nebbia-strokes.json`（雾笺笔顺数据，缺失时按设计退回字体骨架追踪）。
- 刻意保留：`public/jizura/`（跃动 kinetic 模式的渲染页与编辑器，属于功能本体）；
  `onnxruntime-android` 推理引擎、`public/glass-presets` 等界面资源。

## 阶段四：删除模组页面与模组管理（0.7.29.17）

Node 运行时移除后模组在安卓端已不能加载，用户可见的模组入口一并删除：

- 设置里的模组分类（`ModsPage.tsx`、`pages/mods/` 的市场面板与已安装面板）、导航与
  `settings-mods` 命令、设置子视图 `'mods'` 均移除；
- 命令面板的「Mods (Experimental)」命令与 `modsSurface`（打开模组管理整页）移除；
- 删除 `src/mods/manager/`、`src/mods/export/`（透明歌词视频导出页）、`src/mods/useModsStore.ts`、
  模组的启动失败提示 `faultNotice.ts`（会跳转模组列表）、安卓模组 shim `android/androidModsBridge.ts`；
- 删除模组市场数据：`src/data/communityMods.ts`、`foliumCatalog.ts`、`officialDownloads.ts`。
- 保留 Folium 注册表等内部基础设施（歌词样式调参、场景设置、播放面板等核心界面仍引用它）。

## 阶段五：歌词渲染流畅化，保留登录界面（0.7.29.20）

参照 KaMusic 原生 OpenGL 栈「字形只栅格一次、不逐帧重栅格」的思路，把 Web 端最重的逐帧发光
开销固化关掉，不动登录与各站点账户体系：

- `src/stores/useLyricFlatSettingsStore.ts`：歌词扁平化写死开启，忽略 localStorage 旧值与任何写入。
  一次性关掉 DOM（text-shadow / drop-shadow / background-clip 渐变）与 canvas（shadowBlur）两条
  逐帧发光路径，字只需栅格一次，不再每帧新建 glyph strike。
- `src/utils/glowBlurQuantize.ts`：发光量化全平台写死开启，`setGlowBlurQuantized` 忽略省电模式恢复、
  命令面板等路径的关闭请求，作为扁平化的双保险。
- 保留既有的手机默认 30fps（掉帧降 24、滞回不回弹 60）与 Android 默认 1× 渲染像素比。
- 登录界面完整保留：`src/components/login/` 26 文件、`LoginHost` 挂在 AppSurface 最外层，
  酷狗/网易云/QQ/B站等各站点扫码登录与 `api.folia-ce.cn` 云服务地址均不动。

## 出包

拉本分支，`npm run cap:sync:android`（等价于 `build:capacitor` + `cap sync android`），再用 Gradle 出包；
模型权重无需预置，首次使用时会联网下载。

提交带 `[skip ci]`，Actions 不会触发。

## 网页版 Folia（`/folia/`）不能丢

应用本体在 `LocalAudioServer` 的随机端口上提供网页端：静态页 `public/folia-remote.html`、
`api/state` 快照、`api/command` 指令队列；网页与 App 共用同一份曲库和播放状态。
`7ce0985` 阶段一曾把 `public/folia-remote.html` 整块删掉，现补回（与 main 同内容），
删了会显示「网页版 Folia 的资源没打进包里」。

局域网客户端访问 `http://手机IP:端口` 时，服务现在先 302 跳到 `/folia/`：
页面里的接口是相对路径，必须在 `/folia/` 下才解析得对。`allowLanClients` 与
`remoteUiEnabled` 由 `FoliaNativePlugin.foliaRemotePrepare` 一起打开，
`LocalAudioServer` 的 403 收口仍只放行 `/remote-audio/`、`/folia/` 和网页入口，
本地曲库、媒体缓存、导入文件对局域网一律拒绝。
