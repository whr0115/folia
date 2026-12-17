import React from 'react';
import ReactDOM from 'react-dom/client';
import './i18n/config';
import './index.css';
import App from './App';
import AppSplashGate from './components/AppSplashGate';
import RemoteControlApp from './components/remote/RemoteControlApp';
import ObsBrowserSourceApp from './components/obs/ObsBrowserSourceApp';
import ObsNowPlayingSourceApp from './components/obs/ObsNowPlayingSourceApp';
import ObsPlayerCapSourceApp from './components/obs/ObsPlayerCapSourceApp';
import { initializeLocalCoverRuntime } from './services/localCoverRuntime';
import { installLibrarySuiteChromeCommands } from './library/app/installLibrarySuiteChromeCommands';
// 模组启动链恢复：client 入口随首屏注册，同时保留 P0-2/P0-4 的 i18n 与样式惰性加载。
import { noteFoliumFirstScreenMounted, startFoliumForMainWindow } from './mods/runtime/mainWindowStart';
import { i18nReady } from './i18n/config';
import { ensureVisualizerLoaded } from './components/visualizer/registry';
import { librarySuitesReady } from './library/registry';
import { installNativeDragGuard } from './utils/nativeDragGuard';
import { installFoliumHomePageDismissal } from './components/app/home/foliumHomePageDismissal';
import { prewarmSavedVisualizer, prewarmVisualizersWhenIdle } from './components/visualizer/prewarmVisualizers';
import { bootNavidromeServerPreset } from './services/navidromeServerPreset';
import { isNavidromeEnabled } from './services/navidromeService';
import { setNavidromeEnabledState } from './stores/useLibraryStore';
import { isMainAppSurface, isObsBrowserSourceSurface, isPerfCheckSurface, isRemoteControlSurface, obsSourceKind } from './utils/appSurface';
import { bootLog, bootStep } from './utils/bootLog';
// 手机适配的整套覆盖样式。规则全部由 <html data-folia-phone-fit='true'> 门控，
// 开关关着时这里等于一张空表，上游桌面布局不会被碰到。放在 bootstrap 而不是 App 里，
// 是为了让下面按 URL 挂的几个根（远程控制 / OBS）也能拿到同样的属性语义。
import './styles/androidPhoneFit.css';
import { installHdslbImageFixer } from './services/bilibili/hdslbImage';
// 安卓的安全区必须在画第一帧之前就落进 CSS 变量：env(safe-area-inset-*) 在安卓 WebView 上
// 不可信（只报挖孔不报系统栏，无刘海全 0），顶部控件会被状态栏压住。
import { installPhoneInsets } from './services/phoneInsets';
installPhoneInsets();
installHdslbImageFixer();
// 副作用 import：store 在模块加载时就把 `<html data-reduce-motion>` 写好并保持同步。放在 bootstrap
// 而不是 App 里，是因为下面按 URL 挂的根不止 App —— 远程控制窗口的进度辉光也读这个属性。
import './stores/useMotionSettingsStore';
// 同上：液态玻璃的开关（`<html data-liquid-glass='on'>` + 注入器）也要在画第一帧之前就挂好。
import './stores/useGlassSurfaceSettingsStore';

// src/bootstrap.tsx
// Mounts the React app after index.tsx installs runtime-level browser shims.

/*
 * 首屏给模组 client 的注册窗口：所有 client 合起来最多等这么久，超时未就绪的
 * 不挡首屏，等它们真的起来了再接上（mainWindowStart.ts）。这个上限只在这里。
 */
const FIRST_SCREEN_MOD_WAIT_MS = 1500;

// #394: with a selection on the page, native drag-and-drop would hijack slider gestures. Installed
// here, for every surface this bundle mounts, rather than inside App so the remote-control and OBS
// roots are covered too and App.tsx does not grow. See utils/nativeDragGuard.ts.
installNativeDragGuard();
bootStep('bootstrap', '启动模块已加载');

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
// The performance check's window, loaded only there.
const PerfCheckApp = React.lazy(() => import('./components/perfCheck/PerfCheckApp'));
const isObsBrowserSource = isObsBrowserSourceSurface;
// obsSource=now-playing / playercap: static OBS overlay that connects directly to NowPlaying / PlayerCap in the browser (no Electron SSE relay).
const isNowPlayingObsSource = isObsBrowserSource && obsSourceKind === 'now-playing';
const isPlayerCapObsSource = isObsBrowserSource && obsSourceKind === 'playercap';
const isRemoteControl = isRemoteControlSurface;
// Mod clients belong to the main app window only. The remote-control window
// also has the Electron bridge, but mod state pushes only reach the main
// window, so a client activated there would never be torn down.
const isMainApp = isMainAppSurface;

// 首帧挂载后触发样式空闲预暖，并通知模组运行时首屏已挂载。
// 这个 effect 在同一次 commit 里排在所有子组件 effect 之后，因此首屏每个模组的
// mount 都已返回——正是模组启动可以收尾的时刻。
const FirstScreenMounted: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    React.useEffect(() => {
        noteFoliumFirstScreenMounted();
        prewarmVisualizersWhenIdle();
    }, []);
    return <>{children}</>;
};

// 整个应用之前没有任何 ErrorBoundary：渲染或 useEffect 里只要抛一个错，
// React 19 就会把整个 root 卸载，启动屏 600ms 后照常移除，只剩一片黑屏。
// 这里兜住：出错时显示可读的错误界面（而不是黑屏），并把完整堆栈写进常驻日志。
type BootBoundaryState = { error: Error | null };
class BootErrorBoundary extends React.Component<{ children: React.ReactNode }, BootBoundaryState> {
    state: BootBoundaryState = { error: null };

    static getDerivedStateFromError(error: Error): BootBoundaryState {
        return { error };
    }

    componentDidCatch(error: Error, info: React.ErrorInfo) {
        const detail = `${error?.stack || error?.message || String(error)}\n${info?.componentStack || ''}`;
        try {
            (window as unknown as { __foliaDiag?: { crash?: (m: string) => void } }).__foliaDiag?.crash?.(detail);
        } catch (_e) { /* 日志系统不可用时不能二次抛错 */ }
        bootLog('error', 'React 渲染异常：' + detail, true);
    }

    private copyLog = () => {
        try {
            const diag = (window as unknown as { __foliaDiag?: { copy?: () => void; dump?: () => string } }).__foliaDiag;
            if (diag?.copy) { diag.copy(); return; }
            const ta = document.createElement('textarea');
            ta.value = diag?.dump?.() || this.state.error?.stack || '';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
        } catch (_e) { /* ignore */ }
    };

    render() {
        const error = this.state.error;
        if (!error) return this.props.children;
        const detail = error.stack || error.message || String(error);
        return (
            <div style={{
                position: 'fixed', inset: 0, zIndex: 2147483000, background: '#09090b', color: '#fafafa',
                padding: '22px 18px', boxSizing: 'border-box', overflow: 'auto', font: '14px/1.6 system-ui, sans-serif',
            }}>
                <h1 style={{ fontSize: 18, margin: '0 0 10px' }}>Folia 运行出错</h1>
                <p style={{ color: '#a1a1aa', margin: '0 0 12px' }}>
                    界面渲染被中断，已用错误页代替黑屏。请复制下面内容发给开发者；右下角「日志」按钮可看完整启动日志。
                </p>
                <pre style={{
                    whiteSpace: 'pre-wrap', wordBreak: 'break-all', background: '#111113', border: '1px solid #27272a',
                    borderRadius: 8, padding: 12, color: '#f87171', fontSize: 12, userSelect: 'text',
                }}>{detail}</pre>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
                    <button type="button" onClick={this.copyLog} style={btnStyle}>复制日志</button>
                    <button type="button" onClick={() => window.location.reload()} style={btnStyle}>重新加载应用</button>
                    <button type="button" onClick={() => {
                        (window as unknown as { __foliaDiag?: { open?: () => void } }).__foliaDiag?.open?.();
                    }} style={btnStyle}>打开完整日志</button>
                </div>
            </div>
        );
    }
}
const btnStyle: React.CSSProperties = {
    padding: '8px 14px', border: '1px solid #3f3f46', borderRadius: 8,
    background: '#27272a', color: '#fafafa', fontSize: 13,
};

const renderApp = () => root.render(
    <BootErrorBoundary>
    <React.StrictMode>
      <AppSplashGate>
        {isNowPlayingObsSource
          ? <ObsNowPlayingSourceApp />
          : isPlayerCapObsSource
            ? <ObsPlayerCapSourceApp />
            : isObsBrowserSource
              ? <ObsBrowserSourceApp />
              : isRemoteControl
                ? <RemoteControlApp />
                : isPerfCheckSurface
                  ? <React.Suspense fallback={null}><PerfCheckApp /></React.Suspense>
                  : <FirstScreenMounted><App /></FirstScreenMounted>}
      </AppSplashGate>
    </React.StrictMode>
    </BootErrorBoundary>
  );

// Library suites declare their chrome actions in their manifests; the palette cannot import the
// registry, so the commands are put into its list here, before anything renders (main window only,
// like the mod commands below). A clashing execute shortcut throws here, at startup.
if (isMainApp) installLibrarySuiteChromeCommands();

// 保存的歌词样式可以趁首屏加载遮罩还在时先准备（雾笺在后台编着色器，见 visualizer/prewarmVisualizers.ts）。
// 不等它，和下面的 mod 加载一起跑；别的启动慢的样式等首屏出来、页面空闲时再准备（FirstScreenMounted）。
if (isMainApp) prewarmSavedVisualizer();

// P0-2 / P0-4：等当前语言包与当前样式的实现加载完再撤首屏遮罩。
// 两者都是动态 import，失败也不能卡住启动（下面的 8s 兜底仍在）。
void i18nReady.then(() => bootLog('i18n', '当前语言包就绪'));
void librarySuitesReady.then(() => bootLog('library', '曲库套件就绪'));

// 模组 client 启动：渲染端在这里注册内置与已安装模组的 client，首屏最多等
// FIRST_SCREEN_MOD_WAIT_MS，超时未就绪的不挡首屏。非主窗口直接跳过。
const bootFolium = async () => {
    if (!isMainApp) return;
    bootStep('mods', '启动模组运行时');
    installFoliumHomePageDismissal();
    await startFoliumForMainWindow({ firstScreenWaitMs: FIRST_SCREEN_MOD_WAIT_MS });
    bootLog('mods', '模组运行时启动完成');
};

const bootStartupAssets = async () => {
    bootStep('i18n', '加载当前语言包与曲库套件');
    await Promise.all([i18nReady, librarySuitesReady]);
    if (!isMainApp) return;
    try {
        const saved = window.localStorage.getItem('visualizer_mode');
        if (saved) {
            bootStep('visualizer', '加载已保存的歌词样式：' + saved);
            await ensureVisualizerLoaded(saved);
            bootLog('visualizer', '已保存样式就绪');
        }
    } catch (error) {
        // 存储不可用或样式未就绪都不阻塞首屏。
        bootLog('visualizer', '已保存样式加载失败（不阻塞启动）', true);
    }
};

// Docker 预置的 Navidrome 凭据要在渲染前落进 localStorage（原因见 services/navidromeServerPreset.ts）。
// 和 mod 加载并行跑，自带超时，失败只是这次不套用。
const bootNavidrome = async () => {
    if (!isMainApp) return;
    bootLog('bootstrap', '检查 Navidrome 预置');
    const result = await bootNavidromeServerPreset();
    // useLibraryStore 在模块加载时就读过开关，这里补一次同步。
    if (result === 'applied') setNavidromeEnabledState(isNavidromeEnabled());
    bootLog('bootstrap', 'Navidrome 预置检查完成');
};

// allSettled：语言包/样式实现加载失败也要等预置写完再渲染，失败原因单独打出来，不吞掉。
// 启动链上的每一步都是 await 串起来的，而 #app-splash 遮罩要等 renderApp 跑完才移除。
// 只要其中任何一步不 settle（WebView 里的 serviceWorker.ready、Dexie 打开、某个 host
// 桥调用），遮罩就会永久停在首屏动画上。这里给整条链套一个兜底超时：先渲染出界面，
// 迟到的初始化结果被忽略。
const BOOT_RENDER_FALLBACK_MS = 8_000;
let hasRendered = false;
const renderOnce = () => {
    if (hasRendered) return;
    hasRendered = true;
    bootStep('mount', '挂载 React 界面');
    renderApp();
};
const bootFallbackTimer = setTimeout(() => {
    bootLog('bootstrap', '8 秒兜底触发：启动链未结束，强制渲染界面', true);
    renderOnce();
}, BOOT_RENDER_FALLBACK_MS);

void Promise.allSettled([bootStartupAssets(), bootFolium(), bootNavidrome()])
    .then(([assets, mods, navidrome]) => {
        if (assets.status === 'rejected') {
            console.error('[Bootstrap] startup assets failed:', assets.reason);
            bootLog('bootstrap', '启动资源加载失败：' + String(assets.reason), true);
        }
        if (mods.status === 'rejected') {
            console.warn('[Bootstrap] mod runtime start failed:', mods.reason);
            bootLog('bootstrap', '模组运行时启动失败：' + String(mods.reason), true);
        }
        if (navidrome.status === 'rejected') {
            console.warn('[Navidrome] Server preset boot failed:', navidrome.reason);
            bootLog('bootstrap', 'Navidrome 预置失败：' + String(navidrome.reason), true);
        }
    })
    .finally(() => {
        clearTimeout(bootFallbackTimer);
        bootLog('bootstrap', '启动链结束，准备渲染');
        // Not in the performance check's window: the cover migration it may start writes through a
        // first-party channel (the main window runs it).
        if (!isPerfCheckSurface) initializeLocalCoverRuntime();
        renderOnce();
    });
