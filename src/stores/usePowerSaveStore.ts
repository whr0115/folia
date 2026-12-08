import { create } from 'zustand';
import { getStoredBoolean, setStoredBoolean } from './storagePrimitives';
import { MOTION_SURFACE_IDS, useMotionSettingsStore } from './useMotionSettingsStore';
import { useVisualizerSettingsStore } from './useVisualizerSettingsStore';
import type { RenderPixelRatio, VisualizerFrameRate, VisualizerMode } from '../types';

// src/stores/usePowerSaveStore.ts
// 低配机 / 老手机的一键省电模式。
//
// 只做一件事：把散在「动画与性能」「降低动态效果」两处的开销一次性压下去，
// 关掉的时候按开启前的快照原样还回去 —— 不会把用户自己调过的帧率、像素比、动效偏好洗掉。
//
// 快照落在 localStorage：应用被系统杀掉是常态，重启后 powerSave 仍为开时不能
// 凭空造一份「原值」去还原，得用当初存下来的那一份。

const ENABLED_KEY = 'folia.powerSaveMode';
const SNAPSHOT_KEY = 'folia.powerSaveSnapshot';

type PowerSaveSnapshot = {
    visualizerMode: VisualizerMode;
    frameRate: VisualizerFrameRate;
    pixelRatio: RenderPixelRatio | null;
    glowBlurQuantize: boolean;
    surfaces: Record<string, boolean>;
    followSystem: boolean;
};

const readSnapshot = (): PowerSaveSnapshot | null => {
    if (typeof window === 'undefined') return null;
    try {
        const raw = localStorage.getItem(SNAPSHOT_KEY);
        return raw ? JSON.parse(raw) as PowerSaveSnapshot : null;
    } catch {
        return null;
    }
};

const writeSnapshot = (snapshot: PowerSaveSnapshot | null) => {
    if (typeof window === 'undefined') return;
    if (snapshot === null) {
        localStorage.removeItem(SNAPSHOT_KEY);
    } else {
        localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot));
    }
};

type PowerSaveState = {
    powerSaveEnabled: boolean;
    handleSetPowerSaveMode: (enable: boolean) => void;
};

export const usePowerSaveStore = create<PowerSaveState>((set) => ({
    powerSaveEnabled: getStoredBoolean(ENABLED_KEY, false),
    handleSetPowerSaveMode: (enable) => {
        const visualizer = useVisualizerSettingsStore.getState();
        const motion = useMotionSettingsStore.getState();

        if (enable) {
            // 已经开着就别重复压：再存一次快照会把「上一次的省电值」当成原值。
            if (!getStoredBoolean(ENABLED_KEY, false)) {
                writeSnapshot({
                    visualizerMode: visualizer.visualizerMode,
                    frameRate: visualizer.visualizerFrameRate,
                    pixelRatio: visualizer.renderPixelRatio,
                    glowBlurQuantize: visualizer.glowBlurQuantize,
                    surfaces: { ...motion.reducedMotionSurfaces },
                    followSystem: motion.followSystemReducedMotion,
                });
            }
            // 静止画面 + 30 帧上限 + 0.75 倍画布 + 辉光量化 + 全部界面降级。
            visualizer.handleSetVisualizerMode('still', { notify: false, preserveRandom: true });
            visualizer.handleSetVisualizerFrameRate(30);
            visualizer.handleSetRenderPixelRatio(0.75);
            visualizer.handleToggleGlowBlurQuantize(true);
            motion.handleToggleFollowSystemReducedMotion(false);
            for (const surface of MOTION_SURFACE_IDS) {
                motion.handleToggleReducedMotionSurface(surface, true);
            }
        } else {
            const snapshot = readSnapshot();
            if (snapshot) {
                visualizer.handleSetVisualizerMode(snapshot.visualizerMode, { notify: false, preserveRandom: true });
                visualizer.handleSetVisualizerFrameRate(snapshot.frameRate);
                visualizer.handleSetRenderPixelRatio(snapshot.pixelRatio);
                visualizer.handleToggleGlowBlurQuantize(snapshot.glowBlurQuantize);
                motion.handleToggleFollowSystemReducedMotion(snapshot.followSystem);
                for (const surface of MOTION_SURFACE_IDS) {
                    motion.handleToggleReducedMotionSurface(surface, snapshot.surfaces[surface] ?? false);
                }
            }
            writeSnapshot(null);
        }
        setStoredBoolean(ENABLED_KEY, enable);
        set({ powerSaveEnabled: enable });
    },
}));
