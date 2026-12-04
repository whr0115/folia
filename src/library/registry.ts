import React from 'react';
import type {
    LibraryCardRailProps,
    LibraryDeclaredActions,
    LibrarySuiteId,
    LibrarySuiteManifest,
    LibrarySuiteStageProps,
    LibrarySuiteTransitions,
    LibrarySurfaceComponent,
    LibrarySurfaceId,
    LibrarySurfacePropsMap,
} from './core/suite/suite.contract';
import { buildLibrarySuiteIndex, DEFAULT_LIBRARY_SUITE_ID, isLibrarySuiteChoiceAvailable } from './core/suite/librarySuites';
import { SUITE_META } from './suiteMeta';

// src/library/registry.ts
// P0-4：只 eager SUITE_META（套件 id / i18n key / 目录名），四套 entry.ts 的实现
// 走不带 eager 的 import.meta.glob。同步解析在加载完成前回退默认 suite（grid），
// 加载完成后换成真实索引；首屏遮罩仍在，用户看不到这一瞬的回退。

type LibrarySuiteEntryModule = { default?: LibrarySuiteManifest };
const suiteLoaders = import.meta.glob<LibrarySuiteEntryModule>('./suites/*/entry.ts');

const NullSurface: React.ComponentType<any> = () => null;

/** 加载完成前的同步兜底索引：任何 surface 都回退默认 suite，组件先给空占位。 */
const makeFallbackIndex = () => {
    const suites = SUITE_META.map(meta => ({
        id: meta.id,
        labelKey: meta.labelKey,
        surfaces: {},
    })) as unknown as LibrarySuiteManifest[];
    const fallbackSuite = suites.find(suite => suite.id === DEFAULT_LIBRARY_SUITE_ID) ?? suites[0];
    return {
        suites,
        has: (id: string) => suites.some(suite => suite.id === id),
        get: (id: string) => suites.find(suite => suite.id === id),
        resolveId: (_id: string) => fallbackSuite.id as LibrarySuiteId,
        resolve: (_surface: string, _id: string) => ({
            suite: fallbackSuite,
            declaration: { component: NullSurface, actions: [] },
            declaredActions: {} as LibraryDeclaredActions,
            isFallback: true,
        }),
        resolveStage: (_id: string) => null,
    } as unknown as ReturnType<typeof buildLibrarySuiteIndex>;
};

let SUITE_INDEX = makeFallbackIndex();

/** 启动期并行加载四套 manifest；bootstrap.tsx 在撤遮罩前等它。 */
export const librarySuitesReady: Promise<void> = (async () => {
    const modules = await Promise.all(Object.entries(suiteLoaders).map(async ([path, load]) => {
        try { return (await load()).default; } catch (error) {
            console.error('[LibraryRegistry] suite entry failed:', path, error);
            return undefined;
        }
    }));
    const manifests = modules.filter((m): m is LibrarySuiteManifest => Boolean(m));
    if (manifests.length) SUITE_INDEX = buildLibrarySuiteIndex(manifests);
})();

export { DEFAULT_LIBRARY_SUITE_ID };

export const listLibrarySuites = (): readonly LibrarySuiteManifest[] => SUITE_INDEX.suites;
export const hasLibrarySuite = (suiteId: string): suiteId is LibrarySuiteId => SUITE_INDEX.has(suiteId);
export const getLibrarySuite = (suiteId: string): LibrarySuiteManifest | undefined => SUITE_INDEX.get(suiteId);

export const resolveCardRail = (): React.ComponentType<LibraryCardRailProps> | undefined => (
    getLibrarySuite(DEFAULT_LIBRARY_SUITE_ID)?.cardRail as unknown as React.ComponentType<LibraryCardRailProps> | undefined
);

export const resolveActiveLibrarySuiteId = (suiteId: string): LibrarySuiteId => SUITE_INDEX.resolveId(suiteId);
export const hasLibrarySuiteChoice = (): boolean => isLibrarySuiteChoiceAvailable(SUITE_INDEX.suites);

export type ResolvedLibrarySurface<Surface extends LibrarySurfaceId> = {
    suiteId: LibrarySuiteId;
    component: React.ComponentType<LibrarySurfacePropsMap[Surface]>;
    declaredActions: LibrarySurfacePropsMap[Surface]['declaredActions'];
    transitions: LibrarySuiteTransitions | undefined;
    isFallback: boolean;
};

const resolvedCache = new Map<string, ResolvedLibrarySurface<LibrarySurfaceId>>();

export const resolveLibrarySurface = <Surface extends LibrarySurfaceId>(
    surface: Surface,
    suiteId: string,
): ResolvedLibrarySurface<Surface> => {
    const resolved = SUITE_INDEX.resolve(surface, suiteId);
    const cacheKey = `${surface}\u0000${resolved.suite.id}\u0000${resolved.isFallback}`;
    const cached = resolvedCache.get(cacheKey);
    if (cached) return cached as unknown as ResolvedLibrarySurface<Surface>;
    const result: ResolvedLibrarySurface<Surface> = {
        suiteId: resolved.suite.id,
        component: resolved.declaration.component as unknown as React.ComponentType<LibrarySurfacePropsMap[Surface]>,
        declaredActions: resolved.declaredActions as LibrarySurfacePropsMap[Surface]['declaredActions'],
        transitions: resolved.suite.transitions,
        isFallback: resolved.isFallback,
    };
    resolvedCache.set(cacheKey, result as unknown as ResolvedLibrarySurface<LibrarySurfaceId>);
    return result;
};

export const resolveLibrarySurfaceActions = (surface: LibrarySurfaceId, suiteId: string): LibraryDeclaredActions => (
    resolveLibrarySurface(surface, suiteId).declaredActions
);

export const listLibrarySuiteOverlays = (): ReadonlyArray<{
    suiteId: LibrarySuiteId;
    Overlay: React.ComponentType<{ enabled: boolean }>;
}> => SUITE_INDEX.suites.flatMap(suite => (
    suite.transitions?.Overlay
        ? [{ suiteId: suite.id, Overlay: suite.transitions.Overlay as unknown as React.ComponentType<{ enabled: boolean }> }]
        : []
));

export type ResolvedLibraryStage = {
    suiteId: LibrarySuiteId;
    component: React.ComponentType<LibrarySuiteStageProps>;
};

export const resolveLibraryStage = (suiteId: string): ResolvedLibraryStage | null => (
    SUITE_INDEX.resolveStage(suiteId) as unknown as ResolvedLibraryStage | null
);

export const libraryStageHandsOffWall = (suiteId: string): boolean => {
    const stage = resolveLibraryStage(suiteId);
    return Boolean(stage && SUITE_INDEX.get(stage.suiteId)?.stageWallHandoff);
};

export const forgetLibraryLayouts = (sessionKey: string): void => {
    for (const suite of SUITE_INDEX.suites) {
        suite.layout?.forget(sessionKey);
    }
};
