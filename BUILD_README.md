# 构建说明 · whr0115/folia 维护分支

本仓库是**完整源码**，不是补丁包：clone 下来即可构建。当前基线为社区版 0.7.29.2，
包名 `top.izuna.foliamajor`，更新源为本仓库的 GitHub Releases。

## 环境要求

| 组件 | 版本 |
| --- | --- |
| Node.js | 20 LTS 及以上 |
| Java | Temurin 21（Android Gradle 插件要求 17+，实测 21 最稳） |
| Android SDK | platform android-35 / android-36，build-tools 35.0.0，NDK（仓库内模型校验会用到） |
| Gradle | 8.14.x（用仓库自带 wrapper 时以 `gradle/wrapper/gradle-wrapper.properties` 为准） |
| 内存 | 建议 4GB 以上可用；Gradle 参数里已有 `-Xmx3000m -XX:+UseSerialGC`，小内存机器别删 |

`ANDROID_HOME` / `ANDROID_SDK_ROOT` 需指向 SDK 目录；首次构建会自动补齐 Gradle 依赖与 Node 依赖。

## 构建命令

```bash
npm ci
npm run cap:sync:android
cd android && ./gradlew assembleRelease --console=plain --no-daemon
```

`npm run cap:sync:android` 是仓库自带的正确链路，依次做：

1. `build:capacitor` —— 以 `FOLIA_BUILD_TARGET=capacitor` 跑 Vite 前端构建；
2. `models:android` —— 校验 / 补齐原生分析模型，模型已在仓库内时直接跳过、不联网下载；
3. `cap sync android` —— 把 web 产物、插件与原生配置同步进 `android/`。

**不要拆开手写这三步**：少了模型校验或用了错误的构建目标，产物会缺资源或在启动时报模型缺失。

产物：`android/app/build/outputs/apk/release/app-release-unsigned.apk`（或带签名的变体）。

## 签名

CI 与本地发布都用同一份 keystore，保证覆盖安装不丢数据。

```bash
zipalign -p -f -v 4 app-release-unsigned.apk folia-unsigned-aligned.apk
apksigner sign --ks folia.jks --ks-key-alias folia \
  --ks-pass pass:folia123 --key-pass pass:folia123 \
  --out folia-0.7.29.2-release-signed.apk folia-unsigned-aligned.apk
apksigner verify folia-0.7.29.2-release-signed.apk
```

**keystore 不要写进仓库**，也不要把口令贴到公开 Issue。发布产物命名沿用
`folia-<version>-release.apk`，应用内更新检查按 `release` 后缀挑 APK。

## 内存吃紧时

- 保留 `-Xmx3000m -XX:MaxMetaspaceSize=512m -XX:ReservedCodeCacheSize=128m -XX:+UseSerialGC`；
- 加 `-Pkotlin.compiler.execution.strategy=in-process -Porg.gradle.workers.max=2`；
- 复用 `~/.gradle`、`node_modules` 与已下载的 SDK，别重新下载大文件；
- 前端构建产物与 `android/app/src/main/assets/public/` 同步一次即可，重复 sync 会重写整个目录。

## 构建后建议核对

1. 五套语言逐一切换、缺省回退正常；
2. 设置 → 帮助 → 版本更新能看到 Aurora Update 八节长文；
3. 冷启动后弹一次「能看见正式页面了吗」，确认后右下角日志按钮收起；帮助页可手动叫回；
4. 连接与集成 → 系统歌词里，状态栏歌词开关会先弹权限引导；
5. 字体市场只显示 12 款 OFL 字体，点卡片能下载并应用；
6. release 包不刷控制台日志、不暴露调试入口；
7. 覆盖安装旧版不丢账号与设置（签名一致）。

## 文档索引

| 文件 | 内容 |
| --- | --- |
| `README.md` / `README.en.md` | 项目说明、安装更新、权限、兼容性、常见问题 |
| `BUILD_README.md` | 本文件，构建与签名 |
| `src/services/onlineMusic/UPSTREAMS.md` | 上游与协议来源 |
| `docs/OPTIMIZATION.md` | 早期体积与启动优化记录 |
| `LICENSE` | AGPL-3.0 全文 |

真机验收需自行完成：仓库侧只做静态检查与构建链路校验，不代替设备测试。
