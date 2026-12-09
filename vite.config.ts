import path from 'path';
import { fileURLToPath } from 'url';
import { type ConfigEnv, type UserConfig, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import { commandPinyinPlugin } from './dev/pinyin/commandPinyinPlugin.mjs';
import { traditionalLocalePlugin } from './dev/i18n/traditionalLocalePlugin.mjs';
import { icuFoliaDataPlugin } from './dev/icuFolia/icuFoliaDataPlugin.mjs';
import { nebbiaStrokesPlugin } from './dev/nebbia/nebbiaStrokesPlugin.mjs';
import { normalizeBuildCommit, resolveBuildKind, resolveBuildRepo, resolveDevBuildKindOverride } from './dev/build/buildIdentity.mjs';
import { VitePWA } from 'vite-plugin-pwa';
import { execSync } from 'child_process';
import { createHash } from 'crypto';
import fs from 'fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const LYRIC_PROXY_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,OPTIONS,PATCH,DELETE,POST,PUT',
  'Access-Control-Allow-Headers': [
    'X-CSRF-Token',
    'X-Requested-With',
    'Accept',
    'Accept-Version',
    'Content-Length',
    'Content-MD5',
    'Content-Type',
    'Date',
    'X-Api-Version',
    'KG-Rec',
    'KG-RC',
    'KG-CLIENTTIMEMS',
    'mid',
    'x-router',
  ].join(', '),
};

const LYRIC_PROXY_IGNORED_FORWARD_HEADERS = ['host', 'connection', 'content-length', 'origin', 'referer'];

function isAllowedLyricProxyHost(hostname: string): boolean {
  return hostname === 'qq.com' || hostname.endsWith('.qq.com') ||
    hostname === 'y.gtimg.cn' ||
    hostname === 'kugou.com' || hostname.endsWith('.kugou.com') ||
    hostname === 'kgimg.com' || hostname.endsWith('.kgimg.com');
}

function setLyricProxyCorsHeaders(res: import('http').ServerResponse): void {
  Object.entries(LYRIC_PROXY_CORS_HEADERS).forEach(([key, value]) => {
    res.setHeader(key, value);
  });
}

function sendLyricProxyJson(res: import('http').ServerResponse, statusCode: number, body: unknown): void {
  setLyricProxyCorsHeaders(res);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function readDevRequestBody(req: import('http').IncomingMessage): Promise<Uint8Array<ArrayBuffer>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    req.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
    req.on('error', reject);
  });
}

function devLyricProxyPlugin() {
  return {
    name: 'folia-dev-lyric-proxy',
    apply: 'serve' as const,
    configureServer(server: ViteDevServer) {
      server.middlewares.use(async (req, res, next) => {
        const requestUrl = new URL(req.url ?? '/', 'http://localhost');
        if (requestUrl.pathname !== '/api/lyric-proxy') {
          next();
          return;
        }

        if (req.method === 'OPTIONS') {
          setLyricProxyCorsHeaders(res);
          res.statusCode = 200;
          res.end();
          return;
        }

        const targetUrlStr = requestUrl.searchParams.get('url');
        if (!targetUrlStr) {
          sendLyricProxyJson(res, 400, { error: 'Missing url parameter' });
          return;
        }

        try {
          const targetUrl = new URL(targetUrlStr);
          if (!isAllowedLyricProxyHost(targetUrl.hostname)) {
            sendLyricProxyJson(res, 403, { error: 'Forbidden: Domain not allowed' });
            return;
          }

          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (!LYRIC_PROXY_IGNORED_FORWARD_HEADERS.includes(key.toLowerCase()) && value) {
              headers.set(key, Array.isArray(value) ? value.join(', ') : value);
            }
          }

          const hasBody = ['POST', 'PUT', 'PATCH'].includes(req.method ?? '');
          const response = await fetch(targetUrl.toString(), {
            method: req.method,
            headers,
            body: hasBody ? await readDevRequestBody(req) : undefined,
          });

          setLyricProxyCorsHeaders(res);

          res.statusCode = response.status;
          res.statusMessage = response.statusText;
          const contentType = response.headers.get('content-type');
          if (contentType) {
            res.setHeader('Content-Type', contentType);
          }

          const buffer = Buffer.from(await response.arrayBuffer());
          res.end(buffer);
        } catch (error) {
          console.error('Vite lyric proxy request failed:', error);
          sendLyricProxyJson(res, 500, { error: 'Proxy request failed', details: String(error) });
        }
      });
    },
  };
}


/*
 * 低版本 WebView 的颜色降级。
 *
 * 之前只降了 JS 语法（build.target='es2018'）和补了运行时 API，CSS 这半边没动。
 * color-mix() 要 Chrome 111+，WebView 96 上整条声明被引擎丢掉；本仓库有 106 条
 * 「整条值就是 color-mix」的声明，其中 25 条还是 CSS 变量定义 —— 变量一丢，
 * 所有引用它的文字色、底色、描边全部落回继承值，界面就变成一层半透明蒙版，
 * 看着像换了一套页面。
 *
 * 做法：构建期给每条含 color-mix 的声明补一条**前置**声明，把 color-mix(...) 换成
 * 它的第一个颜色参数（通常是 var(--x) 或 currentColor），再保留原声明在后。
 * 新浏览器用后者覆盖，旧浏览器至少拿得到可见的颜色。动态变量参与的 mix 没法
 * 静态算成精确 rgb，这里是「先看得见」的兜底，不是像素级还原；透明度会丢失，
 * 所以旧 WebView 上部分色块会比新机稍实一点。
 */
function legacyCssColorFallback() {
  // 找到 value 里所有 color-mix(...) 的范围（参数里可能嵌 var() / rgb() 的括号）。
  const ranges = (value) => {
    const out = [];
    const marker = 'color-mix(';
    let from = 0;
    for (;;) {
      const start = value.indexOf(marker, from);
      if (start < 0) break;
      let depth = 0;
      let end = -1;
      for (let i = start + marker.length - 1; i < value.length; i += 1) {
        const ch = value[i];
        if (ch === '(') depth += 1;
        else if (ch === ')') {
          depth -= 1;
          if (depth === 0) { end = i + 1; break; }
        }
      }
      if (end < 0) break;
      out.push({ start, end, inner: value.slice(start + marker.length, end - 1) });
      from = end;
    }
    return out;
  };

  // 按顶层逗号切 color-mix 的参数；第一段是 in srgb 之类的色彩空间，跳过。
  const splitTop = (inner) => {
    const parts = [];
    let depth = 0;
    let cur = '';
    for (const ch of inner) {
      if (ch === '(' || ch === '[') depth += 1;
      else if (ch === ')' || ch === ']') depth -= 1;
      if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    if (cur.trim()) parts.push(cur.trim());
    return parts;
  };

  // 从 color-mix 的参数里挑一个能直接写进 CSS 的颜色。
  const firstColor = (inner) => {
    const parts = splitTop(inner);
    for (let i = 1; i < parts.length; i += 1) {
      const match = parts[i].match(/^(var\(\s*--[\w-]+\s*\)|#[0-9a-fA-F]{3,8}|rgba?\(|hsla?\(|currentColor|[a-zA-Z]+)/i);
      if (!match) continue;
      const color = match[1];
      if (/^transparent$/i.test(color)) continue;
      return color;
    }
    return '';
  };

  // 把值里每个 color-mix(...) 换成它的第一个颜色；换不出来就返回 null（不补这条）。
  const degrade = (value, found) => {
    let out = '';
    let cursor = 0;
    for (const hit of found) {
      const color = firstColor(hit.inner);
      if (!color) return null;
      out += value.slice(cursor, hit.start) + color;
      cursor = hit.end;
    }
    out += value.slice(cursor);
    return out;
  };

  const declaration = /^(\s*)([-\w]+)(\s*:\s*)([^;{}]+?)(\s*!important)?\s*;/gm;

  return {
    name: 'folia-legacy-css-color-fallback',
    enforce: 'pre',
    transform(code, id) {
      if (id.includes('node_modules') || !/\.css($|\?)/.test(id)) return null;
      let touched = false;
      const next = code.replace(declaration, (all, indent, prop, sep, rawValue, important) => {
        if (indent.includes('@supports')) return all;
        const value = rawValue.trim();
        if (value.indexOf('color-mix(') < 0) return all;
        const found = ranges(value);
        if (!found.length) return all;
        const fallback = degrade(value, found);
        if (!fallback) return all;
        touched = true;
        return indent + prop + sep + fallback + (important || '') + ';\n' + all;
      });
      return touched ? { code: next, map: null } : null;
    },
  };
}

export default async function viteConfig(_config: ConfigEnv): Promise<UserConfig> {
  const isCapacitorBuild = process.env.FOLIA_BUILD_TARGET === 'capacitor';
  // 本地登录：Android 包把三家音源的 API 基址写成哨兵值 `extension`，请求交给内置在
  // App 里的接口代码（src/nativeBridge/api/*）+ 原生 OkHttp，不再依赖任何外部服务器。
  // 写在配置里而不是 .env 里，是因为 .env.local 是给网页/桌面用的服务器地址，
  // 而 process.env 在 Vite 的 env 解析里最后生效，能稳定覆盖它。
  // VITE_FOLIA_API_BASE 保持不变：AI 主题与歌词代理确实还需要那个服务端。
  if (isCapacitorBuild) {
    process.env.VITE_NETEASE_API_BASE = 'extension';
    process.env.VITE_QQ_API_BASE = 'extension';
    process.env.VITE_KUGOU_API_BASE = 'extension';
    // 波点同样没有可配的后端：桌面端由 Electron 内置，Android 由 src/nativeBridge/api/bodian.js 顶上。
    process.env.VITE_BODIAN_API_BASE = 'extension';
  }
  let commitHash = '';
  if (process.env.VERCEL_GIT_COMMIT_SHA) {
    commitHash = process.env.VERCEL_GIT_COMMIT_SHA.substring(0, 7);
  } else {
    try {
      commitHash = execSync('git rev-parse --short HEAD').toString().trim();
    } catch (e) {
      console.warn('Could not get commit hash:', e);
      commitHash = 'unknown, probably dev version';
    }
  }

  let gitBranch = '';
  if (process.env.VERCEL_GIT_COMMIT_REF) {
    gitBranch = process.env.VERCEL_GIT_COMMIT_REF;
  } else {
    try {
      gitBranch = execSync('git rev-parse --abbrev-ref HEAD').toString().trim();
    } catch (e) {
      console.warn('Could not get git branch:', e);
      gitBranch = 'unknown';
    }
  }

  let commitSuffix = '';
  const canResolveCommitName = /^[0-9a-f]{7,40}$/i.test(commitHash) && !/^0+$/.test(commitHash);
  if (canResolveCommitName) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2000);
      const res = await fetch(`https://namoe.izuna.top/api/namoe?hash=${commitHash}`, {
        signal: controller.signal
      });
      clearTimeout(timeout);

      if (res.ok) {
        const data = await res.json() as { name?: string };
        if (data?.name) {
          commitSuffix = `/${data.name}`;
        }
      }
    } catch (e) {
      // Ignore errors during fetch to prevent build failure
    }
  }
  if (process.env.REQUIRE_COMMIT_NAME === 'true' && canResolveCommitName && !commitSuffix) {
    throw new Error(`Could not resolve the commit name for ${commitHash}`);
  }

  // 请求 AMLL 官方 API 时 UA 里的构建身份，见 dev/build/buildIdentity.mjs
  const buildRepo = resolveBuildRepo(process.env, () => execSync('git remote get-url origin', { stdio: ['ignore', 'pipe', 'ignore'] }).toString());
  const buildCommit = normalizeBuildCommit(commitHash);
  // 官方 / 自部署 / 非官方：设置里的版本号、扫码诊断报告和反馈入口都会读它
  // 开发服务器可以用 FOLIA_DEV_BUILD_KIND 钉住（Playwright 用）；vite build 不认这个变量。
  const buildKind = resolveDevBuildKindOverride(_config.command, process.env) ?? resolveBuildKind(process.env);

  const appVersionLabel = process.env.APP_VERSION_LABEL?.trim() || 'Realeco';
  // 应用内显示的版本号：测试版写在 package.json 的 displayVersion 里（桌面打包只吃三段 semver，
  // `.devN` 或四段会被 electron-builder 改写），没写就用 version。
  const packageVersion = ((): string => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf-8'));
    return String(pkg.displayVersion ?? pkg.version);
  })();
  const appReleaseChannel = process.env.APP_RELEASE_CHANNEL?.trim().toLowerCase() || 'realeco';
  const dockerStackVersion = process.env.DOCKER_STACK_VERSION?.trim() || '';

  // The /__folia_cover/ route (public/folia-cover-sw.js) runs inside the PWA worker instead of as a
  // worker of its own: a scope holds one registration, so a second script at '/' replaced sw.js and
  // left the precache with nothing to serve it offline. The query is the file's content hash: an edit
  // to it alone still changes sw.js, and the new copy is not taken from the HTTP cache (imported
  // scripts go through it under the default updateViaCache).
  const localCoverWorkerImport = `folia-cover-sw.js?v=${createHash('sha256')
    .update(fs.readFileSync(path.resolve(__dirname, 'public/folia-cover-sw.js')))
    .digest('hex')
    .slice(0, 12)}`;

  return {
    base: process.env.ELECTRON === 'true' || isCapacitorBuild ? './' : '/',
    worker: {
      format: 'es'
    },
    optimizeDeps: {
      // The app's own pages only. Left to its default (every **/*.html under the root) the startup
      // dep scan also crawls each git worktree under .claude/worktrees, a whole copy of the app apiece.
      entries: ['*.html'],
      // Only metadataParser.worker.ts imports music-metadata, and the startup dep scan does not
      // follow worker entries. Left out, the first local import discovers it at runtime, Vite
      // re-optimizes, and every open page is force-reloaded ("optimized dependencies changed").
      include: ['music-metadata'],
    },
    build: {
      /*
       * 低版本 Android System WebView 兼容（原生侧最早把门槛钉在 100，现已取消拦截）。
       * esnext 产物里的 ??= / ?. / 顶层 await / :has() 会让 80~99 直接语法错误白屏；
       * 降到 es2018 后 oxc 转译这些语法，再配合 index.html 的内联 ES5 兜底脚本与
       * src/utils/webViewCompat.ts 补齐缺失的内建 API（80+ 可完整运行）。
       * 注意：Chromium 61 以下连 <script type="module"> / 动态 import 都不认，
       * 产物不会执行，只能靠启动日志屏诊断；要让它完整跑需要另一套 ES5/IIFE
       * 产物与 UI 降级，是独立工程，不在本次改动内。
       */
      target: 'es2018',
      cssTarget: 'chrome61',
      // release 包不出 sourcemap：省体积，也省首屏解析。
      sourcemap: false,
      // 不要设置 esbuild 选项、也不要用 minify: 'esbuild'：本仓库 Vite 8 走 oxc，
      // package-lock 里没有 esbuild 包，一旦注册 vite:esbuild-transpile，worker 打包
      // 会调 transformWithEsbuild 直接报 ERR_MODULE_NOT_FOUND。release 控制台日志
      // 由 capacitor.config.ts 的 loggingBehavior: 'none' 关闭，不依赖这里。
      // 动态 import 的预加载 polyfill 必须在（老 WebView 没有 modulepreload）。
      modulePreload: { polyfill: true },
      // 低端机首屏 JS 解析量：把大 chunk 的阈值提示调低，构建时能看见回归。
      chunkSizeWarningLimit: 700,
      rollupOptions: {
          input: {
            main: 'index.html',
            stageClient: 'stage-client.html',
            // P0-1：模组导出页入口整体移除，不再产出一个独立的 modExport bundle。
            // 动态壁纸那层 WebView 加载的页面（见 src/entries/wallpaperSurface.ts）。
            wallpaper: 'wallpaper.html',
          },
        output: {
          // Rolldown ignores manualChunks once codeSplitting is set, so every manual split lives here.
          codeSplitting: {
            groups: [
              // three.js is a large dependency used only by the diorama 3D visualizer. Split it into its
              // own chunk so it doesn't bloat the main bundle past the PWA precache size limit (each file
              // must stay under workbox.maximumFileSizeToCacheInBytes to be cached for offline use).
              { name: 'three', test: /[\\/]node_modules[\\/]three[\\/]/ },
              // lucide's dynamicIconImports (folium.ui.icon, theme lyricsIcons) makes every icon a dynamic
              // entry, so rolldown gives each icon a chunk of its own - the ones the app imports by name
              // too, which turns them into ~200 single-file startup requests the precache leaves out.
              // An icon referenced by more than its own loader is one the app imports: keep those in
              // one ordinary chunk.
              {
                name: 'lucide-icons',
                test: /[\\/]node_modules[\\/]lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/]/,
                minShareCount: 2,
              },
            ],
          },
          // Icons only reachable through dynamicIconImports stay one chunk each (~1600 of them), loaded
          // when a mod or a theme's lyricsIcons asks for that icon. They live in one directory so the
          // PWA precache can leave them out; workbox.runtimeCaching keeps the ones that get used.
          chunkFileNames(chunk) {
            return chunk.moduleIds.some(id => id.includes('/node_modules/lucide-react/dist/esm/icons/'))
              && chunk.moduleIds.length === 1
              ? 'assets/folium-icons/[name]-[hash].js'
              : 'assets/[name]-[hash].js';
          },
        },
      },
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      watch: {
        // Build output and model weights are not sources, and watching them breaks packaging: the
        // watcher opens a handle on every directory it finds, and electron-builder packages by
        // extracting Electron into release/win-unpacked.tmp and renaming it to release/win-unpacked.
        // On Windows that rename fails with EPERM while anything holds the directory - so a dev
        // server left running in another terminal kills every `npm run build:electron`.
        // .claude holds the git worktrees of parallel sessions, each a full checkout of the repo:
        // watched, they cost one handle per file (hundreds of thousands on Windows), and setting
        // those up starves the dev server for minutes before it answers the first page.
        ignored: ['**/release/**', '**/models/**', '**/.claude/**'],
      },
    },
    plugins: [
    legacyCssColorFallback(),
      devLyricProxyPlugin(),
      commandPinyinPlugin(),
      traditionalLocalePlugin(),
      icuFoliaDataPlugin(),
      nebbiaStrokesPlugin(),
      react(),
      ...(isCapacitorBuild ? [] : [VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg'],
        devOptions: {
          enabled: true
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 5000000,
          importScripts: [localCoverWorkerImport],
          // Docker serves this file dynamically; it must never be pinned in the PWA precache.
          // The cover route is stored with the worker script itself, so precaching it is redundant.
          // folia-cover-sw-standalone.js 只有 Capacitor 打包会注册，Web 端别把它算进预缓存。
          globIgnores: [
            '**/runtime-config.js',
            '**/assets/folium-icons/**',
            '**/folia-cover-sw.js',
            '**/folia-cover-sw-standalone.js',
          ],
          runtimeCaching: [{
            // Per-icon chunks load on demand. Their names are content-hashed, so an icon cached on
            // first use can be served as-is when the app later starts offline.
            urlPattern: /\/assets\/folium-icons\/[^/]+\.js$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'folia-lucide-icons',
              expiration: { maxEntries: 400 },
            },
          }],
          // API navigations must reach the deployment platform instead of the SPA shell. Opening a
          // local cover in its own tab is a navigation too, and the cover route already answers it.
          navigateFallbackDenylist: [/^\/api(?:\/|$)/, /^\/__folia_cover\//]
        },
        manifest: {
          name: 'Folia Music',
          short_name: 'Folia',
          description: 'A beautiful AI-themed music player',
          theme_color: '#09090b',
          background_color: '#09090b',
          display: 'standalone',
          icons: [
            {
              src: 'icon.svg',
              sizes: '512x512',
              type: 'image/svg+xml',
              purpose: 'any maskable'
            }
          ]
        }
      })])
    ],
    define: {
      '__COMMIT_HASH__': JSON.stringify(commitHash + commitSuffix),
      '__GIT_BRANCH__': JSON.stringify(gitBranch),
      '__BUILD_REPO__': JSON.stringify(buildRepo),
      '__BUILD_COMMIT__': JSON.stringify(buildCommit),
      '__BUILD_KIND__': JSON.stringify(buildKind.kind),
      '__BUILD_HOST__': JSON.stringify(buildKind.host ?? ''),
      // 测试版的名字在 displayVersion 里（桌面打包只吃三段 semver，见 android/app/build.gradle）。
      '__APP_VERSION__': JSON.stringify(packageVersion),
      '__APP_VERSION_LABEL__': JSON.stringify(appVersionLabel),
      '__APP_RELEASE_CHANNEL__': JSON.stringify(appReleaseChannel),
      '__DOCKER_STACK_VERSION__': JSON.stringify(dockerStackVersion)
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      }
    }
  };
}
