// src/utils/appSplash.ts
// 控制 index.html 内联的启动日志屏：首帧挂载完成后直接移除（无淡出动画、无 CSS 过渡）。
import { bootDone } from './bootLog';

const SPLASH_ELEMENT_ID = 'app-splash';
// 启动完成后静态多留 600ms，让用户能看到最后几行日志；不是动画，只是停留。
const DONE_LINGER_MS = 600;

// 移除首屏加载遮罩；遮罩不存在（OBS 源已提前移除、或已经调用过）时是空操作。
export const hideAppSplash = (): void => {
    const splash = document.getElementById(SPLASH_ELEMENT_ID);
    if (!splash) {
        return;
    }
    bootDone();
    // 启动屏 600ms 后无条件移除。常驻诊断层（diag-v6）已把全部日志存进
    // 右下角面板与 localStorage，不需要靠钉住启动屏来留证据。
    // 之前「出错就保留」被一个早期的非致命错误误触发，反而把已经正常渲染
    // 的应用整片盖住，表现就是「启动完成一闪而过 + 永久黑屏」。
    // 若应用真的渲染失败，ErrorBoundary 会显示错误页；若 root 被清空，
    // 诊断层会自动弹出日志面板。
    window.setTimeout(() => {
        splash.remove();
        // 启动屏一撤，正式页面就在眼前了 —— 这时候才问「能看见吗」。
        const ask = (window as unknown as { __foliaAskBootConfirm?: () => void }).__foliaAskBootConfirm;
        ask?.();
    }, DONE_LINGER_MS);
};
