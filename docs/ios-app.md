# Folia iOS（iPhone）

把 Folia 的网页应用装进 Capacitor 的 iOS 容器，用 AVPlayer 出声，支持锁屏 / 控制中心 /
耳机的播放控制。iOS 工程在 `ios/`，与 Android 共用同一份 `src/`。

## 能做什么

- 在线搜索、账号登录、歌单、歌词、前台队列（与 Web 版同一套 omni 路由）。
- 播放交给原生 AVPlayer：锁屏后继续播（`UIBackgroundModes = audio`）。
- 锁屏 / 控制中心 / 耳机：播放、暂停、拖动进度、上一首、下一首。
- 屏幕常亮开关（界面里的「保持屏幕常亮」与「播放时常亮」）。
- 状态栏显示 / 隐藏（歌词页与横屏）。

## 不做什么（首版范围）

- 均衡器、频谱、人声分离、音频链路诊断：这些是 Android 原生 DSP 链的能力，
  iOS 上界面会退回 Web 设置，不会假装生效（见 `nativePlayerCapabilities.ts`）。
- 后台自动下一首：iOS 没有 Android 那种常驻前台服务。App 进程还活着时由 Web 队列
  推进；锁屏 / 长时间后台后 WKWebView 的 JS 可能被挂起，此时播完当前曲即停，需要真机
  验证连续播放行为。
- 本地音乐导入、Android 壁纸 / 状态栏歌词 / 模组加载等 Android 专属功能。

## 构建（只能在 macOS 上做）

当前仓库的沙箱是 Linux，无法编译、签名或生成 IPA；以下步骤需要一台装了 Xcode 的 Mac。

1. 安装依赖并生成 Web 产物、同步到 iOS 工程：

   ```bash
   npm ci
   npm run cap:sync:ios
   ```

2. 打开工程：

   ```bash
   npm run cap:open:ios
   ```

3. 在 Xcode 的 `App` target → Signing & Capabilities：
   - 选自己的 Team（免费 Apple ID 也可以）；
   - Bundle Identifier 改成自己唯一的（默认 `top.izuna.foliamajor` 若被占用就换一个）；
   - 真机第一次安装需要在 iPhone 上「设置 → 通用 → VPN 与设备管理」里信任开发者证书。
     免费账号签名 7 天过期，到期重新 Run 一次即可。

4. 选真机 → Run。首次启动会加载打包进 App 的 `dist/`，不需要连电脑。

命令行构建（可选）：

```bash
cd ios/App
xcodebuild -project App.xcodeproj -scheme App -configuration Release \
  -destination 'generic/platform=iOS' -archivePath build/Folia.xcarchive archive
```

未配置开发者证书时只能出未签名产物，无法安装到 iPhone。

## 接口与域名

- 页面来源是 `capacitor://localhost`（Capacitor 在 iOS 上会把 `https` 之类的 scheme 重置成默认值，
  所以 `server.iosScheme` 不生效）；在线接口仍需在 `.env` / 构建环境里配置 `VITE_*_API_BASE`。
- 自建服务常见 `http://` 局域网地址，`Info.plist` 里开了 `NSAllowsArbitraryLoads`。
  这是侧装自用配置；若要上架 App Store，应改成按域名的最小 ATS 例外。
- `FoliaNative.httpRequest` 在 iOS 用 URLSession 实现，并合并 `HTTPCookieStorage` 与
  WKWebView 的 Cookie，供封面 / 部分平台接口绕开 CORS。

## 代码位置

| 作用 | 文件 |
| --- | --- |
| iOS 工程与权限 | `ios/App/App/Info.plist` |
| 桥控制器（本地插件注册） | `ios/App/App/FoliaBridgeViewController.swift` |
| 原生播放（AVPlayer） | `ios/App/App/FoliaIosPlayerCoordinator.swift` |
| `FoliaNativePlayer` 插件 | `ios/App/App/FoliaIosPlayerPlugin.swift` |
| 锁屏 / 控制中心 | `ios/App/App/FoliaNowPlayingController.swift` |
| HTTP / Cookie / 系统动作 | `ios/App/App/FoliaNativePlugin.swift` |
| 平台能力分层 | `src/services/playbackEngine/nativePlayerCapabilities.ts` |
| iOS 锁屏信息桥 | `src/hooks/useIosNowPlayingBridge.ts` |

改原生方法名或事件字段时，Web 侧 `src/services/playbackEngine/nativePlayerPlugin.ts`
与 Swift 两处必须同时改。

## 已知限制

- 尚未在真机验证：本仓库只保证工程、代码与 Web 产物齐全，需要在 Mac 上签名安装后
  自行走一遍搜索、登录、播放、锁屏控制。
- 系统「正在播放」只在原生 AVPlayer 接手当前曲时显示；回落 `<audio>` 的本地歌（blob:）
  不推锁屏元数据，避免出现点了没反应的按钮。
- 系统「正在播放」的封面由原生按地址下载；`blob:` / `data:` 地址会退回歌曲原始封面
  地址，没有可用地址时不显示封面。
- 音源一旦过期（签名 URL），恢复播放依赖 Web 侧的在线恢复逻辑；App 被系统挂起后
  无法重新解析。
