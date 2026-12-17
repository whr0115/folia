import React from 'react';
import { type VisualizerMode } from '../../types';
import { BUILTIN_VISUALIZER_MODES, DEFAULT_VISUALIZER_MODE, assertBuiltinModeList } from '../../types/visualizerModes';
import { registerVisualizerModeLabelResolver } from '../../utils/visualizerModeLabel';
import {
    type VisualizerEntryModule,
    type VisualizerRegistryEntry,
    type VisualizerSharedProps,
} from './definition';
import { VISUALIZER_META, VISUALIZER_ENTRY_PATHS } from './visualizerMeta';

export type {
    VisualizerRegistryEntry,
    VisualizerSettingsPanelProps,
    VisualizerSharedProps,
} from './definition';

/*
 * P0-4：启动期只 eager VISUALIZER_META（名称、顺序、i18n key、预览种子、命令、拍点效果声明）。
 * 13+ 个 entry.tsx 及其 settingsPanels / QuickControlChip / beatEffects 依赖全部改走
 * 不带 eager 的 import.meta.glob，切样式时才加载对应的实现 chunk。
 * 样式清单、可选项、默认参数、label 与命令一个不少，全部来自同一份源码生成。
 */
const entryLoaders = import.meta.glob<VisualizerEntryModule>('./*/entry.tsx');

/** 已加载实现的函数字段（渲染器、设置面板、快捷参数、预暖、背景判定…）。 */
const IMPLEMENTATION_KEYS = [
    'render', 'renderSettingsPanel', 'renderQuickControls', 'glyph', 'background',
    'showsBackground', 'beatEffectOnScreen', 'prewarm', 'prewarmWhenIdle', 'foliumTunables',
] as const;

const implementationCache = new Map<string, VisualizerRegistryEntry>();
const lazyRenderers = new Map<string, React.LazyExoticComponent<React.ComponentType<any>>>();

const buildVisualizerRegistry = () => {
    const entries: VisualizerRegistryEntry[] = VISUALIZER_META.map(meta => {
        const mode = meta.mode as VisualizerMode;
        const lazyRenderer = React.lazy(async () => {
            await ensureVisualizerLoaded(mode);
            const impl = implementationCache.get(mode);
            return {
                default: (props: VisualizerSharedProps) => (impl
                    ? (impl.render ? impl.render(props) : null)
                    : null),
            };
        });
        lazyRenderers.set(mode, lazyRenderer);
        // 同步函数字段都有安全占位：实现没加载完时返回 null 并后台触发加载，
        // React.lazy 的 Suspense 边界（原 entry.tsx 内部 renderer 已是 lazy，调用方早就提供了）负责等待。
        return {
            ...meta,
            render: (props: VisualizerSharedProps) => React.createElement(lazyRenderer, props as any),
            renderSettingsPanel: (props: any) => {
                const impl = implementationCache.get(mode);
                if (impl?.renderSettingsPanel) return impl.renderSettingsPanel(props);
                void ensureVisualizerLoaded(mode);
                return null;
            },
            renderQuickControls: (props: any) => {
                const impl = implementationCache.get(mode);
                if (impl?.renderQuickControls) return impl.renderQuickControls(props);
                void ensureVisualizerLoaded(mode);
                return null;
            },
            prewarm: () => { void ensureVisualizerLoaded(mode); },
        } as unknown as VisualizerRegistryEntry;
    });
    const byMode: Partial<Record<VisualizerMode, VisualizerRegistryEntry>> = {};
    entries.forEach(entry => {
        if (byMode[entry.mode]) {
            throw new Error(`[VisualizerRegistry] Duplicate visualizer mode "${entry.mode}"`);
        }
        byMode[entry.mode] = entry;
    });
    return {
        entries: [...entries].sort((left, right) => left.order - right.order),
        byMode,
    };
};

const { entries: VISUALIZER_REGISTRY, byMode: VISUALIZER_REGISTRY_BY_MODE } = buildVisualizerRegistry();

export { VISUALIZER_REGISTRY };

assertBuiltinModeList('VisualizerRegistry', VISUALIZER_REGISTRY.map(entry => entry.mode), BUILTIN_VISUALIZER_MODES);

export { DEFAULT_VISUALIZER_MODE };

/** 切样式时调用：加载该样式的实现 chunk 并把函数字段合并进静态条目。可重复调用，命中缓存即返回。 */
export const ensureVisualizerLoaded = async (mode: string): Promise<void> => {
    if (implementationCache.has(mode)) return;
    const relative = VISUALIZER_ENTRY_PATHS[mode];
    const loader = relative ? entryLoaders[relative] : undefined;
    if (!loader) return;
    const module = await loader();
    if (!module.default) return;
    const impl = module.default;
    implementationCache.set(mode, impl);
    const target = VISUALIZER_REGISTRY_BY_MODE[mode as VisualizerMode];
    if (!target) return;
    for (const key of IMPLEMENTATION_KEYS) {
        const value = (impl as any)[key];
        if (value !== undefined) (target as any)[key] = value;
    }
};

/** 首屏遮罩期间把当前保存的样式实现预加载好，避免第一次渲染等 chunk。 */
export const prewarmVisualizerImplementation = (mode: string) => ensureVisualizerLoaded(mode);

export const hasVisualizerMode = (mode: string | null | undefined): mode is VisualizerMode =>
    Boolean(mode && VISUALIZER_REGISTRY_BY_MODE[mode as VisualizerMode]);

export const getVisualizerRegistryEntry = (mode: VisualizerMode) => {
    const entry = VISUALIZER_REGISTRY_BY_MODE[mode] ?? VISUALIZER_REGISTRY_BY_MODE[DEFAULT_VISUALIZER_MODE]!;
    // 任何一次查询都顺带把实现拉起来；已加载时是 Map 命中，零开销。
    void ensureVisualizerLoaded(entry.mode);
    return entry;
};

export const getVisualizerModeLabel = (mode: VisualizerMode, t: (key: string) => string) => {
    const entry = getVisualizerRegistryEntry(mode);
    const translated = t(entry.labelKey);
    return !translated || translated === entry.labelKey ? entry.labelFallback : translated;
};

export const getVisualizerPreviewStartOffset = (mode: VisualizerMode, loopDuration: number) => {
    if (loopDuration <= 0) return 0;
    return getVisualizerRegistryEntry(mode).previewStartOffset % loopDuration;
};

export const getVisualizerScopedSeed = (mode: VisualizerMode, scope: string) =>
    `${scope}-${getVisualizerRegistryEntry(mode).previewSeed}`;

/*
 * 模组运行时的可视化贡献通道：把 entry 加进活跃注册表，所有遍历
 * VISUALIZER_REGISTRY 或按 mode 查询的地方都能立刻看到，无需重新构建。
 * mode 由加载器加前缀（`mod:<modId>:<id>`），模组无法遮蔽内置样式；重复 mode 会被拒绝。
 */
export const appendVisualizerEntry = (entry: VisualizerRegistryEntry): boolean => {
    if (VISUALIZER_REGISTRY_BY_MODE[entry.mode]) {
        return false;
    }
    VISUALIZER_REGISTRY_BY_MODE[entry.mode] = entry;
    VISUALIZER_REGISTRY.push(entry);
    VISUALIZER_REGISTRY.sort((left, right) => left.order - right.order);
    return true;
};

/*
 * 移除一个运行时贡献的样式（模组停用 / 卸载 / 重载时）：有序表和按 mode 的查找都要清掉。
 * 内置样式没有移除路径（也不需要），它们只存在于初始注册表里。
 */
export const removeVisualizerEntry = (mode: VisualizerMode): boolean => {
    if (!VISUALIZER_REGISTRY_BY_MODE[mode]) {
        return false;
    }
    delete VISUALIZER_REGISTRY_BY_MODE[mode];
    const index = VISUALIZER_REGISTRY.findIndex((entry) => entry.mode === mode);
    if (index >= 0) {
        VISUALIZER_REGISTRY.splice(index, 1);
    }
    return true;
};

registerVisualizerModeLabelResolver((mode, t) => (
    hasVisualizerMode(mode) ? getVisualizerModeLabel(mode as VisualizerMode, t) : null
));
