import { Capacitor } from '@capacitor/core';

// src/services/playbackEngine/nativePlayerCapabilities.ts
//
// 原生播放插件的**能力分层**。
//
// 插件名两边相同（FoliaNativePlayer），但 iOS 的 AVPlayer 只有基础传输能力，
// Android 的 ExoPlayer 另外实现了一整套 DSP（均衡器 / 频谱 / 人声分离 / 链路诊断）。
// 界面与后台任务靠这里判断「这一项在这个平台上做不做得了」：
// 判据是平台 + 原生是否真的登记了插件，不能只看方法名（registerPlugin 的代理
// 对任何方法名都答 function）。

export type NativePlayerPlatform = 'android' | 'ios' | 'none';

/** 当前原生播放平台；Web / Electron 是 none。 */
export const nativePlayerPlatform = (): NativePlayerPlatform => {
    if (typeof Capacitor === 'undefined' || !Capacitor.isNativePlatform()) return 'none';
    const platform = Capacitor.getPlatform();
    if (platform === 'android' || platform === 'ios') return platform;
    return 'none';
};

/**
 * 基础传输能力：prepare / play / pause / stop / seek / 音量 / 倍速 / 循环 / 快照 / 事件。
 * Android（ExoPlayer）与 iOS（AVPlayer）都提供。
 */
export const supportsNativePlayerCore = (): boolean => {
    if (nativePlayerPlatform() === 'none') return false;
    return Capacitor.isPluginAvailable('FoliaNativePlayer');
};

/**
 * 进阶 DSP 能力：均衡器、频谱、人声分离、音频链路诊断、原生过渡。
 * 目前只有 Android 的原生音频链实现；iOS 上相关界面与后台任务要整体让开。
 */
export const supportsNativePlayerDsp = (): boolean => (
    nativePlayerPlatform() === 'android' && Capacitor.isPluginAvailable('FoliaNativePlayer')
);

/** 锁屏 / 通知栏的队列镜像与原生兜底切歌（FoliaPlayback）：Android 专属。 */
export const supportsNativePlaybackQueue = (): boolean => nativePlayerPlatform() === 'android';
