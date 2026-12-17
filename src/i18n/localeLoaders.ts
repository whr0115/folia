// src/i18n/localeLoaders.ts
// P0-2：语言包按当前语言动态 import，不再把 en / zh-CN / zh-TW / in / vi 五套
// 一起塞进首屏 browser chunk。zh-TW 仍是构建期虚拟模块（dev/i18n/traditionalLocalePlugin.mjs）。
//
// 语言列表、切换行为、缺省回退结果与改动前完全一致：supportedLngs 仍是这五个，
// fallbackLng 仍是 'en'，中文缺 key 的回退表只在真的加载了 zh-CN 时才 flatten。
// 注意：本项目已重新启用模组系统，mods.* 等文案必须完整保留，不能在加载时剥离。

export type AppLocale = 'en' | 'zh-CN' | 'zh-TW' | 'in' | 'vi';

export const APP_LANGUAGES: readonly AppLocale[] = ['en', 'zh-CN', 'zh-TW', 'in', 'vi'] as const;

type LocaleModule = { default?: Record<string, unknown> } & Record<string, unknown>;

// 不带 eager：Vite/Rolldown 会为每套文案切一个独立 chunk，用到哪套才解析哪套。
const LOCALE_LOADERS: Record<AppLocale, () => Promise<LocaleModule>> = {
    en: () => import('./locales/en.ts'),
    'zh-CN': () => import('./locales/zh-CN.ts'),
    'zh-TW': () => import('virtual:folia-locale-zh-TW'),
    in: () => import('./locales/in.ts'),
    vi: () => import('./locales/vi.ts'),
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
