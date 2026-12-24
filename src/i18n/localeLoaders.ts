// src/i18n/localeLoaders.ts
// lite-extreme：只保留中文两套（zh-CN 主文案、zh-TW 构建期虚拟模块），
// en / in / vi 三套语言包已移除，不再打进 APK。
//
// 语言包按当前语言动态 import，用到哪套才解析哪套。

export type AppLocale = 'zh-CN' | 'zh-TW';

export const APP_LANGUAGES: readonly AppLocale[] = ['zh-CN', 'zh-TW'] as const;

type LocaleModule = { default?: Record<string, unknown> } & Record<string, unknown>;

// 不带 eager：Vite/Rolldown 会为每套文案切一个独立 chunk，用到哪套才解析哪套。
const LOCALE_LOADERS: Record<AppLocale, () => Promise<LocaleModule>> = {
    'zh-CN': () => import('./locales/zh-CN.ts'),
    'zh-TW': () => import('virtual:folia-locale-zh-TW'),
};

const localeCache = new Map<AppLocale, Record<string, unknown>>();

/** 惰性加载一套文案；重复调用命中缓存，不会重复发请求 / 重复解析。 */
export const loadLocale = async (lang: AppLocale): Promise<Record<string, unknown>> => {
    const cached = localeCache.get(lang);
    if (cached) return cached;
    const module = await LOCALE_LOADERS[lang]();
    const resources = (module.default ?? module) as Record<string, unknown>;
    // 模组功能已在本项目重新启用，mods.* 文案有实际 UI 入口消费。
    // 不能再剥离这些键：否则模组设置页会把所有标签显示成原始 i18n key。
    localeCache.set(lang, resources);
    return resources;
};

/** 同步取已加载的文案；没加载过时返回 undefined（调用方据此走惰性回退）。 */
export const getLoadedLocale = (lang: AppLocale): Record<string, unknown> | undefined => localeCache.get(lang);

export const isAppLocale = (value: string): value is AppLocale => (
    (APP_LANGUAGES as readonly string[]).includes(value)
);
