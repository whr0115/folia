// src/utils/bootLog.ts
// 启动日志屏（index.html 内联 ES5 脚本）的 TS 侧打点入口。
// 全局函数由内联脚本定义：即使本模块所在的 bundle 解析/执行失败，日志屏依然能显示错误。
declare global {
    interface Window {
        __foliaBootLog?: (stage: string, detail?: string, isError?: boolean) => void;
        __foliaBootStep?: (stage: string, detail?: string) => void;
        __foliaBootDone?: () => void;
        __foliaBootStop?: () => void;
    }
}

/** 只写一行日志，不推进阶段。 */
export const bootLog = (stage: string, detail?: string, isError = false): void => {
    try {
        if (window.__foliaBootLog) window.__foliaBootLog(stage, detail, isError);
    } catch (_e) {
        // 日志屏不可用时绝不影响启动链。
    }
};

/** 推进「当前走到哪一步」，并写一行日志。 */
export const bootStep = (stage: string, detail?: string): void => {
    try {
        if (window.__foliaBootStep) window.__foliaBootStep(stage, detail);
        else bootLog(stage, detail);
        // 阶段推进走启动屏自己的 step，不经过 __foliaBootLog；同步补进常驻日志，
        // 遮罩移除后仍能回看完整启动过程。
        const diag = (window as unknown as { __foliaDiag?: { add?: (level: string, msg: string) => void } }).__foliaDiag;
        diag?.add?.(stage, detail || '');
    } catch (_e) {
        // 同上。
    }
};

/** 启动完成：状态卡片写「启动完成」。遮罩的移除由 utils/appSplash.ts 负责。 */
export const bootDone = (): void => {
    try {
        if (window.__foliaBootDone) window.__foliaBootDone();
    } catch (_e) {
        // 同上。
    }
};
