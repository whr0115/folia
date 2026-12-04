import type {
    CappellaTuning,
    CadenzaTuning,
    ClassicTuning,
    CladdaghTuning,
    DioramaTuning,
    FumeTuning,
    LumiereTuning,
    MonetTuning,
    PartitaTuning,
    PendoloTuning,
    SonnetTuning,
    TemperaTuning,
    TiltTuning,
    VisualizerMode,
} from '../../types';
import type { VisualizerSharedProps } from './definition';
import type { BackgroundSettingsSlice, BackgroundTuningDefinition, StoredTuning, StoredTuningAdapter, VisualizerTuningAdapter } from './tuningDefinition';
import { TUNING_META } from './tuningMeta';

// src/components/visualizer/tuningRegistry.ts
// Pure-data registry for transporting heterogeneous visualizer tuning without importing renderers.

// The types of the 13 styles that existed before a tuning.ts stated its own. A new style adds no
// line here: its tuning.ts carries the type, and its entry takes the tuning with read().
export interface VisualizerTuningMap {
    classic: ClassicTuning;
    cadenza: CadenzaTuning;
    partita: PartitaTuning;
    fume: FumeTuning;
    claddagh: CladdaghTuning;
    cappella: CappellaTuning;
    tilt: TiltTuning;
    diorama: DioramaTuning;
    monet: MonetTuning;
    pendolo: PendoloTuning;
    sonnet: SonnetTuning;
    tempera: TemperaTuning;
    lumiere: LumiereTuning;
}

export type VisualizerTuningBundle = Partial<VisualizerTuningMap>;

interface VisualizerTuningModule {
    default: VisualizerTuningAdapter;
}

const tuningModules = import.meta.glob<VisualizerTuningModule>('./*/tuning.ts', { eager: true });
const adapters = Object.values(tuningModules).map(module => module.default);
const adaptersByMode = new Map<string, VisualizerTuningAdapter>();

adapters.forEach(adapter => {
    if (adaptersByMode.has(adapter.mode)) {
        throw new Error(`[VisualizerTuningRegistry] Duplicate adapter for "${adapter.mode}"`);
    }
    adaptersByMode.set(adapter.mode, adapter);
});

export const applyVisualizerTuning = (
    mode: VisualizerMode,
    props: VisualizerSharedProps,
    bundle?: VisualizerTuningBundle,
): VisualizerSharedProps => {
    const adapter = adaptersByMode.get(mode);
    const tuning = (bundle as Record<string, unknown> | undefined)?.[mode];
    // A style without `apply` reads its tuning from props.visualizerTunings, so the bundle goes onto the
    // props for every caller, also for one that hands it over only as the third argument (the mod export window).
    const withBundle = bundle && props.visualizerTunings !== bundle ? { ...props, visualizerTunings: bundle } : props;
    return adapter?.apply && tuning ? adapter.apply(withBundle, tuning) : withBundle;
};

export const getVisualizerTuningModes = (): string[] => [...adaptersByMode.keys()];

/** The tuning a lyric style declared; none for a style without settings of its own (a mod's style keeps its own elsewhere). */
export const getVisualizerTuning = (mode: string): VisualizerTuningAdapter | undefined => adaptersByMode.get(mode);

// The backgrounds' tunings are stored the same way, but ride no bundle: a background reads its own from the background config.
/*
 * P0-4（背景部分）：背景调参只 eager TUNING_META 里的纯字段，实现走 lazy glob；
 * 切换背景时才加载对应 tuning.ts。样式主体（./*/tuning.ts）仍保留 eager——
 * 它的 storage.read / merge / reset 是 store 启动时恢复用户数据的同步实现，
 * 一旦 lazy 就会破坏「数据读写结果保持不变」这条硬前提，收益由
 * visualizer/registry.tsx 与 library/registry.ts 两个大头承担。
 */
const backgroundTuningLoaders = import.meta.glob<{ default: BackgroundTuningDefinition }>('./backgrounds/*/tuning.ts');
const backgroundTunings: BackgroundTuningDefinition[] = TUNING_META
    .filter(meta => meta.background)
    .map(meta => ({
        mode: meta.mode,
        settingsKey: meta.settingsKey,
        settingsSetterKey: meta.settingsSetterKey,
        settingsResetterKey: meta.settingsResetterKey,
    } as unknown as BackgroundTuningDefinition));

/** 切背景时把该背景的真实实现合并进来（settingsKey 等元数据已在静态表里）。 */
export const ensureBackgroundTuningLoaded = async (mode: string): Promise<void> => {
    const loader = backgroundTuningLoaders[`./backgrounds/${mode}/tuning.ts`];
    if (!loader) return;
    const module = await loader();
    const impl = module.default;
    const index = backgroundTunings.findIndex(item => item.mode === mode);
    if (index >= 0 && impl) backgroundTunings[index] = impl;
};

/** The tunings the backgrounds declared, each under its background's id. */
export const getBackgroundTunings = (): readonly BackgroundTuningDefinition[] => backgroundTunings;

/**
 * The backgrounds' tunings as a background config carries them: under each background's id, as
 * `{ tuning }`. `settings` holds them under the store's field names (the settings store, or a
 * copy of its fields such as the OBS page receives).
 */
export const backgroundTuningConfig = (settings: Record<string, unknown>): Record<string, { tuning: unknown }> => Object.fromEntries(
    backgroundTunings.map(tuning => [tuning.mode, { tuning: settings[tuning.settingsKey] }]),
);

/** The actions that change and reset the backgrounds' tunings, as the background actions carry them: under each background's id. */
export const backgroundTuningActions = (settings: Record<string, unknown>): Record<string, { onTuningChange: unknown; onResetTuning: unknown }> => Object.fromEntries(
    backgroundTunings.map(tuning => [tuning.mode, {
        onTuningChange: settings[tuning.settingsSetterKey],
        onResetTuning: settings[tuning.settingsResetterKey],
    }]),
);

const backgroundSettingsLoaders = import.meta.glob<{ default: BackgroundSettingsSlice }>('./backgrounds/*/settings.ts');
const backgroundSettingsCache = new Map<string, BackgroundSettingsSlice>();

/** 背景设置分片也走 lazy；首次取用时发起加载，返回已缓存的实现（缺失时为空，不阻塞启动）。 */
export const ensureBackgroundSettingsLoaded = async (): Promise<void> => {
    await Promise.all(Object.entries(backgroundSettingsLoaders).map(async ([path, load]) => {
        try {
            const module = await load();
            if (module.default) backgroundSettingsCache.set(path, module.default);
        } catch (error) {
            console.error('[TuningRegistry] background settings failed:', path, error);
        }
    }));
};

/** The backgrounds' stored settings that are no tuning object: each builds its own store fields. */
export const getBackgroundSettingsSlices = (): BackgroundSettingsSlice[] => {
    void ensureBackgroundSettingsLoaded();
    return [...backgroundSettingsCache.values()];
};

/** The tunings that declare where they are stored, the styles' and the backgrounds': the settings store builds its fields and actions from these. */
export const getStoredVisualizerTunings = (): StoredTuning[] => [
    ...adapters.filter((adapter): adapter is StoredTuningAdapter => Boolean(adapter.storage && adapter.settingsResetterKey)),
    ...backgroundTunings,
];

export const collectVisualizerTunings = (settings: Record<string, unknown>): VisualizerTuningBundle => {
    const bundle: VisualizerTuningBundle = {};
    adapters.forEach(adapter => {
        const value = settings[adapter.settingsKey];
        if (value !== undefined) {
            (bundle as Record<string, unknown>)[adapter.mode] = value;
        }
    });
    return bundle;
};

export const applyVisualizerTuningsToSettings = (
    settings: Record<string, unknown>,
    bundle: VisualizerTuningBundle,
) => {
    adapters.forEach(adapter => {
        const value = (bundle as Record<string, unknown>)[adapter.mode];
        const setter = settings[adapter.settingsSetterKey];
        if (value !== undefined && typeof setter === 'function') {
            setter(value);
        }
    });
};
