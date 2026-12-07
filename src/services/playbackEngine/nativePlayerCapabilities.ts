import { Capacitor } from '@capacitor/core';
import { isCapacitorAndroid, isCapacitorIOS } from '../../platform/runtime';

// src/services/playbackEngine/nativePlayerCapabilities.ts
// 区分两端共有的基础播放能力与 Android 原生 DSP 专属能力。

export type NativePlayerPluginName = 'FoliaNativePlayer' | 'FoliaIosPlayer';

export const getNativePlayerPluginName = (): NativePlayerPluginName => (
    isCapacitorIOS() ? 'FoliaIosPlayer' : 'FoliaNativePlayer'
);

/** registerPlugin 返回的是代理，必须问原生插件表，不能问代理上有没有方法。 */
export const isNativePlayerAvailable = (): boolean => {
    if (typeof Capacitor === 'undefined' || !Capacitor.isNativePlatform()) return false;
    if (!isCapacitorAndroid() && !isCapacitorIOS()) return false;
    return Capacitor.isPluginAvailable(getNativePlayerPluginName());
};

/** EQ、频谱、人声分离与音频链路诊断目前只由 Android 原生播放器提供。 */
export const isAdvancedNativePlayerAvailable = (): boolean => (
    isCapacitorAndroid()
    && typeof Capacitor !== 'undefined'
    && Capacitor.isNativePlatform()
    && Capacitor.isPluginAvailable('FoliaNativePlayer')
);

/** iOS 后台只保证当前曲；只有前台 Web 能接队列时，才由 ended 推进下一首。 */
export const shouldWebAdvanceAfterNativeEnded = (pageHidden: boolean): boolean => (
    isCapacitorIOS() && !pageHidden
);
