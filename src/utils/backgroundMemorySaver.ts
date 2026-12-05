// src/utils/backgroundMemorySaver.ts
//
// 应用被扔到后台时的「省着用」开关。
//
// 已有的渲染总闸负责停 rAF、停 CSS 动画、暂停 <video>；这里补的是**内存**那半：
//   · 通知常驻诊断层停止刷新日志 DOM、少写 localStorage
//   · 标识后台状态，给其它模块一个统一的查询点
//
// 刻意不做的事：不卸载 React 树、不清图片缓存、不动音频管线。后台还在放歌，
// 把这些拆了只会让回前台更慢、甚至丢播放状态。省内存靠「别再增长」，不是「清空」。

import { subscribeBackgroundRenderSuspended } from './backgroundRenderGate';

type DiagWithBackground = {
    setBackground?: (saving: boolean) => void;
};

let installed = false;
let saving = false;

/** 当前是不是在后台省内存模式。 */
export const isBackgroundMemorySaving = (): boolean => saving;

export const ensureBackgroundMemorySaver = (): void => {
    if (installed || typeof window === 'undefined') return;
    installed = true;

    subscribeBackgroundRenderSuspended((next) => {
        saving = next;
        const diag = (window as unknown as { __foliaDiag?: DiagWithBackground }).__foliaDiag;
        try {
            diag?.setBackground?.(next);
        } catch {
            // 诊断层是静态 HTML 提供的，缺了也不该影响前后台切换。
        }
        if (typeof document !== 'undefined') {
            if (next) document.documentElement.setAttribute('data-folia-memory-saving', '1');
            else document.documentElement.removeAttribute('data-folia-memory-saving');
        }
    });
};
