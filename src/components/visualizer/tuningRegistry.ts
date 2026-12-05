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
// 背景调参必须 eager，不能走 lazy：
// useVisualizerSettingsStore 在**模块求值期**就遍历 getStoredVisualizerTunings()，
// 同步调用 readStoredTuning -> localStorage.getItem(storage.key) 并展开 defaults。
// P0-4 曾把这里换成静态元数据造的占位对象（只有 4 个字段名，没有 defaults/storage），
// 于是启动期读 undefined.key 抛 TypeError，bootstrap 的动态 import 变成未处理拒绝，
// 开屏日志停在 (5/11) 不再前进。背景 settings.ts 同理：store 求值期就要拿到分片函数。
// 这 6 个 tuning.ts / 若干 settings.ts 都是纯数据加小函数，eager 的解析成本可忽略；
// 换回来后默认值、存储键、merge/reset 与上游完全一致，用户设置不会丢。
const backgroundTuningModules = import.meta.glob<{ default: BackgroundTuningDefinition }>(
    './backgrounds/*/tuning.ts', { eager: true });
const backgroundTunings: BackgroundTuningDefinition[] = Object.values(backgroundTuningModules)
    .map(module => module.default)
    .filter((tuning): tuning is BackgroundTuningDefinition => Boolean(tuning));

/** 实现已随主 chunk eager 加载，保留导出名兼容调用方；无需再按 mode 合并。 */
export const ensureBackgroundTuningLoaded = async (_mode: string): Promise<void> => {
    // no-op: every background tuning is already present in backgroundTunings.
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

const backgroundSettingsModules = import.meta.glob<{ default: BackgroundSettingsSlice }>(
    './backgrounds/*/settings.ts', { eager: true });
const backgroundSettingsSlices: BackgroundSettingsSlice[] = Object.values(backgroundSettingsModules)
    .map(module => module.default)
    .filter((slice): slice is BackgroundSettingsSlice => Boolean(slice));

/** 同上：启动期已同步可用，保留导出名兼容调用方。 */
export const ensureBackgroundSettingsLoaded = async (): Promise<void> => {
    // no-op: every settings slice is already loaded eagerly.
};

/** The backgrounds' stored settings that are no tuning object: each builds its own store fields. */
export const getBackgroundSettingsSlices = (): BackgroundSettingsSlice[] => backgroundSettingsSlices;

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
