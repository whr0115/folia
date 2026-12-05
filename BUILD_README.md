# Folia 优化版 · 完整可构建仓库（0.7.29.1）

本仓库是**完整源码**，不是补丁包。clone 下来直接构建即可。

## 基线
`Folia-CE/folia-sonnet` tag `0.7.29.1` (commit `914a5b72861329d9c3b7761614bd6e8b2b76405c`)，
已在本仓库把 P0/P1 优化**直接合并进源码路径**。

## 已合并的改动（22 个文件，见 docs/OPTIMIZATION.md）
- P0-1 模组功能块整体移除（原生插件 / Node 运行时 / 48MB so / 53MB 内置模组 / 启动链）
- P0-2 i18n 按语言动态加载（五套语言、切换、回退行为不变）
- P0-3 release 关闭 V8 inspector 与控制台桥接
- P0-4 样式/曲库注册表改 lazy（清单、默认参数不变）
- P1 Android 默认 1× 分辨率 + antialias off；30fps，掉帧 24、稳定回 30，不回 60
- WebView 门槛 100 → 87，语法降到 es2018，加 ES5 兼容兜底

## 构建命令（TRAE / 云端电脑）
```bash
npm ci
npm run cap:sync:android
cd android && ./gradlew assembleRelease
```
`npm run cap:sync:android` 是仓库自带的正确链路（`build:capacitor` 前端构建 →
`models:android` 模型校验/补齐 → `cap sync android`），不要拆开手写。
模型已在仓库内，脚本校验通过会直接跳过、不会联网下载。
产物：`android/app/build/outputs/apk/release/app-release.apk`

## 为保证「clone 完就能 build」做的取舍（重要）
本次**物理删除**了约 101MB 的二进制与静态资源：
`libnode.so`、`assets/folia-node/`、`public/mods/`、`mod-export.html`、cpp 三个文件。
`src/mods/`、`modsCommands.ts`、`modsSurface.ts`、`java/.../mods/` 这几百个**纯文本源码**
予以保留为死代码：它们不再被注册、不再启动 Node、不再复制进 APK；保留是为了让所有
残留 import 仍能解析，避免删目录后 TS/Java 编译报 "Cannot resolve module"。
若你要做源码级「不留残骸」，按编译报错逐条摘 import 即可（都是模组 UI 入口）。

## 需要你在构建后核对
1. 五套语言逐一切换、缺省回退；全部歌词样式逐一切换、默认参数不变
2. 分辨率/帧率设置项手动调高仍生效
3. 设置页若仍显示模组菜单项，摘掉对应 UI 入口（允许改 UI）
4. release 包 `chrome://inspect` 不可见、不刷控制台日志
5. 冷启动 / 常驻内存 / APK 体积（应少约 101MB）

## 文档
`docs/OPTIMIZATION.md` 改动说明 · `docs/删除清单.txt` 删除口径 ·
`docs/自测结果.txt` 本机静态检查 · `docs/original/` 25 个原文件备份（不参与构建）

本机无 npm / Gradle / 真机，**未做实际构建与设备验收**，以上由打包方完成。
