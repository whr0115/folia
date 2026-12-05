// src/utils/appSplash.ts
// 控制 index.html 内联的启动日志屏：首帧挂载完成后直接移除（无淡出动画、无 CSS 过渡）。
import { bootDone, bootLog } from './bootLog';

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
    window.setTimeout(() => {
        // 启动完成后若发生致命脚本错误，保留日志屏（含完整错误行），
        // 否则用户只会看到 600ms 后的一片黑屏，无从排查。
        if ((window as unknown as { __foliaBootFatal?: boolean }).__foliaBootFatal) {
            bootLog('error', '启动后发生致命错误，已保留启动日志屏');
            return;
        }
        splash.remove();
    }, DONE_LINGER_MS);
};
