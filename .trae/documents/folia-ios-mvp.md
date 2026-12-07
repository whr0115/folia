# Folia iPhone 首版移植计划

## Context

用户希望把当前 `https://github.com/whr0115/folia` 做成可在其 iOS 27 iPhone 上使用的苹果应用，并允许为实现目标做较大修改。仓库已有 React 界面、omni 在线音乐服务和 Capacitor Android 容器，因此推荐复用现有产品，而不是另写一个功能残缺的 SwiftUI  Demo。

当前执行环境是 Linux，且没有 `node_modules`、Xcode、iOS SDK 或真机。此次可以交付 iOS 工程、Swift 原生桥、共享 TypeScript 适配和自动化检查；不能在这里编译 IPA、签名或声称已完成 iPhone 真机验收。

## 首版范围

- 真正的 Capacitor iOS App，复用现有首页、搜索、歌单、账号、歌词和设置界面。
- 网易云、QQ、酷狗继续经 omni 与内置 extension API 代码访问在线服务；不另开平台旁路，不要求用户先部署同步服务器。
- 使用 iOS 原生 `AVPlayer` 播放 HTTPS 在线音频，支持播放、暂停、进度、倍速、单曲循环和前台队列自动切歌。
- 配置后台音频、`MPNowPlayingInfoCenter` 与 `MPRemoteCommandCenter`，支持当前歌曲锁屏继续播放及系统播放/暂停/seek。
- 后台只承诺当前歌曲继续播放；WKWebView 挂起时不承诺自动解析并播放下一首。原生队列、URL 过期刷新和后台连续歌单留到后续版本。
- iOS 首版关闭本地音乐导入、Android 通知栏服务、动态壁纸、悬浮歌词、EQ/DSP、原生频谱、人声分离、交叉淡化与本地模型等入口或调用；已有安卓实现保持不变。
- iPad、CarPlay、Apple Music 接入、TestFlight 发布和 App Store 上架不在本次范围内。版本号保持 `0.7.29.2`。

## 实施步骤

### 1. 建立 iOS 容器和资源

- 在 `package.json` 增加精确版本 `@capacitor/ios@8.4.2` 及 `cap:sync:ios`、`cap:open:ios`、iOS 资源脚本，由 npm 更新 `package-lock.json`，不手改锁文件。
- 扩展 `capacitor.config.ts` 的 iOS/WebView 配置，保持 app id `top.izuna.foliamajor`；不开放任意明文网络，不关闭证书校验。
- 用 Capacitor CLI 生成 `ios/` Xcode 工程，提交工程源码、插件注册、Asset Catalog 和依赖清单；在 `.gitignore` 忽略 `ios/App/App/public/`、Pods、构建产物、DerivedData 和个人签名数据，不提交 `cap sync` 可重建的 Web 资源。
- 复用 `android/img/` 的图标与启动图源文件，为 iOS 生成完整图标和 Launch 资源。沿用 Capacitor 8 的最低系统版本，让同一工程运行于 iOS 27，不虚构 iOS 27 SDK 验证。
- 在 `ios/App/App/Info.plist` 只声明首版实际需要的 audio background mode，不申请无关权限。

### 2. 复用在线接口并补 iOS 网络桥

- 将 `src/services/nativeAndroidBridge.ts` 中平台无关的 chrome.storage、cookie、fetch、消息协议与 `src/nativeBridge/api/folia.js` 装载逻辑提取到 `nativeCapacitorBridge.ts`；保留安卓入口行为，新增 iOS 插件选择，`src/index.tsx` 只改桥安装入口。
- 新增 `ios/App/App/Plugins/FoliaIosBridgePlugin.swift`，使用 `URLSession` 和 `HTTPCookieStorage` 实现现有 `cookiesGetAll`、`cookiesGet`、`cookiesSet`、`cookiesRemove`、`cookiesRemoveBatch`、`httpRequest` 契约。
- 保留现有超时、重定向、二进制 base64、重复 `Set-Cookie` 和 8 MiB 响应上限语义；只接受 HTTP/HTTPS，实际 ATS 配置默认仅 HTTPS，日志不记录 Cookie、token 或完整签名 URL。
- 调整 `nativeHttpFetch.ts`、`proxiedUrl.ts`、`webApi.ts` 的原生运行时已别与插件选择，使 iOS 与安卓共用同一请求协议，同时保持 Web/Electron 回退不变。

### 3. 接入原生 AVPlayer 与锁屏控制

- 新增 iOS 插件文件，按职责拆分为 `FoliaIosPlayerPlugin.swift`、`FoliaIosPlayerCoordinator.swift`、`FoliaNowPlayingController.swift`。
- 在 `src/services/playbackEngine/nativePlayerPlugin.ts` 复用现有核心 prepare/play/pause/stop/seek/volume/speed/repeat/snapshot/release 协议与 `foliaNativePlayer` 事件结构，按平台选择 `FoliaNativePlayer` 或 `FoliaIosPlayer`。
- Swift 侧串行执行装源和传输命令，用 source generation/token 丢弃旧源迟到事件；通过 KVO 与结束通知只在 ready、playing、paused、buffering、seeked、ended、error 等边界发事件，继续由 `nativePlaybackEngine.ts` 负责低频事件和墙钟插值，不增加定时位置推送。
- 配置 `AVAudioSession.Category.playback`、音频中断与路由变化处理；同步锁屏标题、艺人、封面、时长、进度与播放状态。首版系统 next/previous 不点亮，避免后台 Web 队列挂起时出现无效按钮。
- `useNativePlaybackRuntime.ts` 在 iOS 前台收到 ended 时调用现有队列结束处理并防止重复切歌；安卓仍由原生服务推进队列，保持现状。
- 新增 `nativePlayerCapabilities.ts`，把基础原生播放与安卓专属音频处理能力分开；在 `nativeEqualizer.ts`、`nativeSpectrumBridge.ts`、`PostEqPane.tsx` 等现有调用点使用能力门控，绝不用空成功响应伪装支持。

### 4. 手机运行细节

- 在 `src/platform/runtime.ts` 增加 `capacitor-ios` 与 `isCapacitorIOS()`，保留 Electron 优先判断和 Android shell 的防误判逻辑；iOS 本地音乐能力返回 false，Web/Android 不变。
- 保留 `viewport-fit=cover` 与现有 `env(safe-area-inset-*)`，避免启用 Android 沉浸式系统栏、回环音频代理和原生队列桥。只有实际预览发现 iOS 布局问题时才做最小样式调整，并同步三份 i18n（若新增文案）。
- 继续使用既有 localStorage/IndexedDB/Dexie，不改存储键，不新增第二套 iOS 设置数据库。

## 关键文件

- 容器：`package.json`、`package-lock.json`、`capacitor.config.ts`、`.gitignore`、`ios/App/App/Info.plist`。
- 网络：`src/services/nativeCapacitorBridge.ts`、`nativeAndroidBridge.ts`、`nativeHttpFetch.ts`、`webApi.ts`、`proxiedUrl.ts`、`ios/App/App/Plugins/FoliaIosBridgePlugin.swift`。
- 播放：`src/services/playbackEngine/nativePlayerPlugin.ts`、`nativePlayerCapabilities.ts`、`nativePlaybackEngine.ts`、`useNativePlaybackRuntime.ts`、`ios/App/App/Plugins/FoliaIos*.swift`。
- 平台与测试：`src/platform/runtime.ts`、`test/unit/platform/runtime.test.ts`、相关 native bridge/playback 单测。

## 验证与交付边界

1. 安装依赖并运行相关 Vitest，覆盖 iOS 运行时识别、插件路由、cookie/二进制响应、能力门控、旧 source 事件过滤，以及“Android ended 不重复切歌、iOS 前台只切一次”。
2. 运行 `npm run typecheck`、`npm run dedicatus`、`npm run lint`、`npm run ci:local`、`npm run build:capacitor` 和产物密钥扫描；新增逻辑按仓库规则补测试。
3. 若有界面调整，运行 `test/render/preview.mjs`，实际打开 PNG 检查，再跑 `layoutCheck.mjs`；不以代码阅读代替真实渲染。
4. 功能收尾时派独立子代理审查全部改动，逐条核实并修复中、高严重度问题，按 `development-workflow` 最多两轮。
5. Linux 中尽量执行 `cap add/sync ios` 并检查生成物；无法执行的 CocoaPods/Xcode 步骤会明确列出，不伪报成功。
6. 后续必须在 macOS/Xcode 中完成 Swift 编译和签名，再在用户的 iOS 27 真机验证：启动与安全区、扫码登录、搜索/歌单/歌词、网易云完整播放、QQ/酷狗实际媒体地址、锁屏当前曲、前台自动下一首、远程 play/pause/seek、中断/耳机拔出、杀进程后会话恢复。共享 TS 改动还需安卓真机回归。
7. 未完成真机验证前不开 PR、不合并、不宣称“已可安装”。交付提供代码与 macOS 构建/安装命令；个人开发者签名、TestFlight 或 App Store 分发需要用户自己的 Apple 签名环境或开发者账号。
