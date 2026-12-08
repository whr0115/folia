import { beforeEach, describe, expect, it, vi } from 'vitest';

const capacitorState = vi.hoisted(() => ({
  native: false,
  platform: 'web',
  available: new Set<string>(),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => capacitorState.native,
    getPlatform: () => capacitorState.platform,
    isPluginAvailable: (name: string) => capacitorState.available.has(name),
  },
}));

import {
  nativePlayerPlatform,
  supportsNativePlaybackQueue,
  supportsNativePlayerCore,
  supportsNativePlayerDsp,
} from '@/services/playbackEngine/nativePlayerCapabilities';

// 当前文件：原生播放的能力分层 —— iOS 只有基础传输，DSP 与队列镜像仍是 Android 专属。

describe('native player capabilities', () => {
  beforeEach(() => {
    capacitorState.native = false;
    capacitorState.platform = 'web';
    capacitorState.available = new Set();
  });

  it('reports no native player on desktop / web', () => {
    capacitorState.available.add('FoliaNativePlayer');
    expect(nativePlayerPlatform()).toBe('none');
    expect(supportsNativePlayerCore()).toBe(false);
    expect(supportsNativePlayerDsp()).toBe(false);
    expect(supportsNativePlaybackQueue()).toBe(false);
  });

  it('requires the plugin to be registered before claiming core support', () => {
    capacitorState.native = true;
    capacitorState.platform = 'ios';
    expect(supportsNativePlayerCore()).toBe(false);
    capacitorState.available.add('FoliaNativePlayer');
    expect(supportsNativePlayerCore()).toBe(true);
  });

  it('keeps DSP and queue mirroring Android-only', () => {
    capacitorState.native = true;
    capacitorState.platform = 'ios';
    capacitorState.available.add('FoliaNativePlayer');
    expect(supportsNativePlayerDsp()).toBe(false);
    expect(supportsNativePlaybackQueue()).toBe(false);

    capacitorState.platform = 'android';
    expect(supportsNativePlayerDsp()).toBe(true);
    expect(supportsNativePlaybackQueue()).toBe(true);
  });
});
