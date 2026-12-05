// src/platform/overlayPermissionGate.ts
//
// 点开任何「要往屏幕上层画东西」的入口之前，先把权限问清楚。
//
// 以前的做法是直接改 store：开关看起来开了，原生那边因为没拿到
// SYSTEM_ALERT_WINDOW 静默不画，用户只能得到「点了没用」。现在统一走这里：
// 先查权限 → 没给就弹一个说明弹窗 → 跳系统授权页 → 回来复查，通过了才放行。
//
// 弹窗是自绘 DOM，不依赖 React 树或 i18n 实例 —— 设置页、字体市场、
// 壁纸叠层任何一处都能直接调，也不会因为某个组件没挂载就失效。

import { isCapacitorAndroid } from './runtime';
import {
    hasWallpaperOverlayPermission,
    openSystemAccessibilitySettings,
    openWallpaperOverlaySettings,
} from './foliaWallpaper';

type Copy = {
    title: string;
    body: string;
    grant: string;
    accessibility: string;
    skip: string;
    waiting: string;
};

const ZH: Copy = {
    title: '先给一下权限',
    body: '「%s」需要「显示在其他应用上层」才能画出来。不给的话开关会看着像开了，实际上什么也不会出现。部分 ROM 还要额外打开无障碍 / 后台弹出界面。',
    grant: '去开启「显示在其他应用上层」',
    accessibility: '打开无障碍设置',
    skip: '暂不开启',
    waiting: '还没检测到授权。去系统设置里打开后，回来会自动继续；也可以再点一次这个入口。',
};
const EN: Copy = {
    title: 'Permission needed first',
    body: '%s needs the "Display over other apps" permission. Without it the switch looks on but nothing is drawn. Some ROMs also require accessibility / background popup permission.',
    grant: 'Open "Display over other apps"',
    accessibility: 'Open accessibility settings',
    skip: 'Not now',
    waiting: 'Permission not detected yet. It will continue automatically when you return, or tap the entry again.',
};

let box: HTMLDivElement | null = null;
let current: Promise<boolean> | null = null;

const closeBox = (): void => {
    if (box && box.parentNode) box.parentNode.removeChild(box);
    box = null;
};

const copyFor = (): Copy => (
    typeof navigator !== 'undefined' && /^zh/i.test(navigator.language || '') ? ZH : EN
);

const askUser = (reason: string): Promise<boolean> => new Promise<boolean>((resolve) => {
    const copy = copyFor();
    let settled = false;
    let timer: number | null = null;
    let ticks = 0;
    let note: HTMLDivElement | null = null;

    // 用函数声明而不是 const 箭头：两者互相引用，声明提升可避开 TDZ。
    function recheck() {
        void hasWallpaperOverlayPermission().then((granted) => {
            if (granted) finish(true);
        });
    }

    function finish(granted: boolean) {
        if (settled) return;
        settled = true;
        if (timer !== null) window.clearInterval(timer);
        document.removeEventListener('visibilitychange', recheck);
        window.removeEventListener('focus', recheck);
        closeBox();
        resolve(granted);
    }

    const startPolling = () => {
        if (timer !== null) return;
        timer = window.setInterval(() => {
            ticks += 1;
            void recheck();
            if (ticks > 90) {
                if (note) note.textContent = copy.waiting;
                finish(false);
            }
        }, 900);
    };

    closeBox();
    const overlay = document.createElement('div');
    overlay.setAttribute('style',
        'position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483644;'
        + 'background:rgba(9,9,11,.82);display:flex;align-items:center;justify-content:center;'
        + 'padding:18px;box-sizing:border-box;font:14px/1.6 system-ui,sans-serif;color:#fafafa;');
    const card = document.createElement('div');
    card.setAttribute('style',
        'width:100%;max-width:360px;background:#18181b;border:1px solid #3f3f46;'
        + 'border-radius:16px;padding:18px;box-shadow:0 20px 60px rgba(0,0,0,.6);');
    const h = document.createElement('div');
    h.textContent = copy.title;
    h.setAttribute('style', 'font-size:16px;font-weight:600;margin-bottom:8px;');
    const p = document.createElement('div');
    p.textContent = copy.body.replace('%s', reason || '这个功能');
    p.setAttribute('style', 'color:#a1a1aa;font-size:13px;');
    note = document.createElement('div');
    note.setAttribute('style', 'color:#fbbf24;font-size:12px;margin-top:10px;min-height:18px;');

    const makeButton = (label: string, primary: boolean, onClick: () => void): HTMLButtonElement => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.setAttribute('style',
            'flex:1;min-width:140px;padding:10px 12px;border-radius:10px;font-size:13px;cursor:pointer;'
            + (primary
                ? 'border:0;background:#60a5fa;color:#0b1220;font-weight:600;'
                : 'border:1px solid #3f3f46;background:#27272a;color:#fafafa;'));
        button.onclick = onClick;
        return button;
    };

    const row = document.createElement('div');
    row.setAttribute('style', 'display:flex;gap:8px;margin-top:14px;flex-wrap:wrap;');
    row.appendChild(makeButton(copy.grant, true, () => {
        void openWallpaperOverlaySettings();
        startPolling();
    }));
    row.appendChild(makeButton(copy.accessibility, false, () => {
        void openSystemAccessibilitySettings();
        startPolling();
    }));
    row.appendChild(makeButton(copy.skip, false, () => finish(false)));

    card.appendChild(h);
    card.appendChild(p);
    card.appendChild(note);
    card.appendChild(row);
    overlay.appendChild(card);
    (document.body || document.documentElement).appendChild(overlay);
    box = overlay;

    // 从系统设置页回来时立刻复查，不必等下一轮轮询。
    document.addEventListener('visibilitychange', recheck);
    window.addEventListener('focus', recheck);
});

/**
 * 确保「显示在其他应用上层」已授权。
 *
 * 非安卓环境直接放行；同一时刻只弹一个窗。返回 true 才允许打开对应功能。
 */
export const ensureOverlayPermission = (reason = ''): Promise<boolean> => {
    if (!isCapacitorAndroid()) return Promise.resolve(true);
    if (current) return current;
    current = (async () => {
        if (await hasWallpaperOverlayPermission()) return true;
        return askUser(reason);
    })().finally(() => { current = null; });
    return current;
};
