import { Activity, Gauge, Globe2, Layers, Palette, RefreshCw, ShieldCheck, Smartphone, Sparkles, Type } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

// src/components/modal/newFeaturesRelease.ts

type NewFeatureCard = {
    id: string;
    icon: LucideIcon;
};

type NewFeaturesRelease = {
    i18nKey: string;
    /** 重大更新：介绍上方显示「<代号> Update · 重大更新」标签；代号不翻译，文案在 help.majorUpdateLabel。
     *  servicePack：同一重大更新的热修复版，标签改成「<代号> Update SP<n> · 重大更新」，文案在 help.servicePackLabel。 */
    majorUpdate?: { codename: string; servicePack?: number };
    features: NewFeatureCard[];
};

// Defines the current release's cards; their localized text lives under i18nKey in every locale.
// 本仓库 2026.12 维护版：十张卡片。文案在四个 locale 的 releaseNotes.whr0115_2026_12 下。
export const NEW_FEATURES_RELEASE: NewFeaturesRelease = {
    i18nKey: 'releaseNotes.whr0115_2026_12',
    majorUpdate: { codename: 'Aurora' },
    features: [
        { id: 'identity', icon: ShieldCheck },
        { id: 'olderWebView', icon: Smartphone },
        { id: 'startup', icon: Activity },
        { id: 'statusBarLyrics', icon: Layers },
        { id: 'fontMarket', icon: Type },
        { id: 'aiProviders', icon: Palette },
        { id: 'loginCleanup', icon: Globe2 },
        { id: 'diagnostics', icon: Sparkles },
        { id: 'checkUpdate', icon: RefreshCw },
        { id: 'performance', icon: Gauge },
    ],
};
