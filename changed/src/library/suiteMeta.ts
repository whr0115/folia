// 自动生成：曲库套件的纯元数据。manifest 里的组件与转场实现仍走 lazy chunk。
export interface SuiteMeta {
    id: string;
    labelKey: string;
    dir: string;
}
export const SUITE_META: readonly SuiteMeta[] = [
    { id: 'seam-full', labelKey: 'libraryBravais.suiteName', dir: 'bravais' },
    { id: 'grid', labelKey: 'libraryTui.rendererGrid', dir: 'grid' },
    { id: 'rhine', labelKey: 'libraryRhine.rendererRhine', dir: 'rhine' },
    { id: 'tui', labelKey: 'libraryTui.rendererTui', dir: 'tui' },
];
export const SUITE_ENTRY_PATHS: Record<string, string> = {
    'seam-full': './suites/bravais/entry.ts',
    'grid': './suites/grid/entry.ts',
    'rhine': './suites/rhine/entry.ts',
    'tui': './suites/tui/entry.ts',
};
