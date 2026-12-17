import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronUp, Download, ExternalLink, ShieldAlert, ShieldCheck } from 'lucide-react';
import {
    FOLIUM_CATALOG,
    FOLIUM_CATEGORIES,
    FOLIUM_TAGS,
    FOLIUM_CATALOG_SOURCE,
    FOLIUM_MARKET_SITE,
    foliumMarketUrl,
    type FoliumCatalogEntry,
    type FoliumOrigin,
} from '../../../../../data/foliumCatalog';
import {
    COMMUNITY_CATALOG_SOURCE,
    fetchCommunityCatalog,
    fetchCommunityZipBase64,
    fetchOfficialZipBase64,
} from '../../../../../data/communityMods';
import { OFFICIAL_DOWNLOADS } from '../../../../../data/officialDownloads';
import { FIELD_CLASS } from '../../kit';
import { openExternalUrl } from '../../../../../utils/openExternalUrl';
import { useModsStore } from '../../../../../mods/useModsStore';

// src/components/modal/settings/pages/mods/ModMarketPanel.tsx
// 官方清单随包内置、离线可翻；qqgroup 来源是上游 QQ 交流群自制模组，运行时从
// whr0115/folia-mod 仓库拉取 catalog.json（含简介）与 zip，联网检索、一键安装。
// 搜索、分类、标签、来源都在本机筛；官方条目「下载」带词直达官方站。

const ORIGINS: FoliumOrigin[] = ['official', 'community', 'beta', 'awesome', 'qqgroup'];
const ORIGIN_KEY: Record<FoliumOrigin, string> = {
    official: 'mods.marketOriginOfficial',
    community: 'mods.marketOriginCommunity',
    beta: 'mods.marketOriginBeta',
    awesome: 'mods.marketOriginAwesome',
    qqgroup: 'mods.marketOriginQqgroup',
};

/** QQ 群模组：从 GitHub 仓库拉 zip → base64 交给原生桥安装；raw 失败自动回退 CDN。
 *  带 sizeKb 做下载后体积比对，超限/超时都会在底层抛错，这里统一转成失败提示。 */
const installCommunityZip = async (zip: string, sizeKb?: number | null): Promise<{ ok: boolean; id?: string; error?: string }> => {
    try {
        const base64 = await fetchCommunityZipBase64(zip, sizeKb);
        return await useModsStore.getState().installModFromZipFile({
            name: zip.split('/').pop() || 'mod.zip',
            base64,
        });
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'install-failed' };
    }
};

/** 官方模组：从 folium-compound 官方站拉带签名的 zip，核对 SHA-256 后安装。 */
const installOfficialZip = async (entry: FoliumCatalogEntry): Promise<{ ok: boolean; id?: string; error?: string }> => {
    const download = OFFICIAL_DOWNLOADS[entry.id];
    if (!download) return { ok: false, error: 'no-download' };
    try {
        const base64 = await fetchOfficialZipBase64(download);
        return await useModsStore.getState().installModFromZipFile({ name: download.fileName, base64 });
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'install-failed' };
    }
};

const PAGE_SIZE = 30;

const chipClass = (active: boolean) => (
    `st-t-fast shrink-0 rounded-lg px-2.5 py-1 text-[12px] leading-5 transition-colors ${
        active
            ? 'bg-[var(--st-accent)] text-[var(--st-on-accent)]'
            : 'bg-[var(--st-fill)] text-[color:var(--st-t2)] hover:bg-[var(--st-fill2)]'
    }`
);

const cardClass = 'rounded-xl bg-[var(--st-card)] shadow-[0_0_0_1px_var(--st-line)]';

const formatSize = (kb: number | null): string => (
    kb === null ? '—' : kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`
);

const DetailRow: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
    <div className="flex flex-wrap items-start gap-x-3 gap-y-0.5 text-[12px] leading-5">
        <span className="shrink-0 text-[color:var(--st-t3)]">{label}</span>
        <span className="min-w-0 break-words text-[color:var(--st-t2)]">{value}</span>
    </div>
);

const ModMarketCard: React.FC<{ entry: FoliumCatalogEntry }> = ({ entry }) => {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const [installing, setInstalling] = useState(false);
    const [installNotice, setInstallNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
    const isAwesome = entry.origin === 'awesome';
    const isCommunityZip = Boolean(entry.downloadUrl);
    const isOfficialZip = Boolean(OFFICIAL_DOWNLOADS[entry.id]);
    const canInstall = isCommunityZip || isOfficialZip;

    const handleInstall = async () => {
        if (!canInstall || installing) return;
        setInstalling(true);
        setInstallNotice(null);
        try {
            const result = isCommunityZip && entry.downloadUrl
                ? await installCommunityZip(entry.downloadUrl, entry.sizeKb)
                : await installOfficialZip(entry);
            setInstallNotice(result.ok
                ? { kind: 'ok', text: t('mods.marketInstalled', { id: result.id ?? entry.id }) }
                : { kind: 'error', text: t('mods.marketInstallFailed', { error: result.error ?? '' }) });
        } finally {
            setInstalling(false);
        }
    };

    return (
        <div className={`${cardClass} px-3 py-2.5`}>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="min-w-0 truncate text-[14px] font-medium text-[color:var(--st-t1)]">{entry.name}</span>
                <span className="rounded-md bg-[var(--st-fill)] px-1.5 py-0.5 text-[11px] text-[color:var(--st-t3)]">
                    {t(ORIGIN_KEY[entry.origin])}
                </span>
                <span className={`inline-flex items-center gap-1 text-[11px] ${entry.signed ? 'text-[color:var(--st-ok)]' : 'text-[color:var(--st-warn)]'}`}>
                    {entry.signed ? <ShieldCheck size={12} /> : <ShieldAlert size={12} />}
                    {t(entry.signed ? 'mods.marketSigned' : 'mods.marketUnsigned')}
                </span>
                {entry.version && <span className="text-[11px] text-[color:var(--st-t3)]">v{entry.version}</span>}
            </div>

            <p className="mt-1 line-clamp-2 whitespace-pre-wrap text-[12px] leading-5 text-[color:var(--st-t2)]">{entry.description}</p>

            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[color:var(--st-t3)]">
                {entry.author && <span>{entry.author}</span>}
                {entry.category !== '其他' && <span>· {entry.category}</span>}
                {entry.tags.slice(0, 3).map(tag => <span key={tag} className="rounded bg-[var(--st-fill)] px-1.5 py-0.5">{tag}</span>)}
                {entry.sizeKb !== null && <span>· {formatSize(entry.sizeKb)}</span>}
                {entry.updatedAt && <span>· {entry.updatedAt}</span>}
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                    type="button"
                    onClick={() => setOpen(v => !v)}
                    className="st-t-fast inline-flex items-center gap-1 rounded-lg bg-[var(--st-fill)] px-2.5 py-1 text-[12px] text-[color:var(--st-t1)] hover:bg-[var(--st-fill2)]"
                >
                    {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                    {t('mods.marketDetail')}
                </button>
                {canInstall ? (
                    <button
                        type="button"
                        disabled={installing}
                        onClick={() => void handleInstall()}
                        className="st-t-fast inline-flex items-center gap-1 rounded-lg bg-[var(--st-accent)] px-2.5 py-1 text-[12px] text-[var(--st-on-accent)] hover:opacity-90 disabled:opacity-60"
                    >
                        <Download size={13} />
                        {t(installing ? 'mods.marketInstalling' : 'mods.marketInstallBundled')}
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={() => void openExternalUrl(isAwesome ? (entry.sourceUrl || FOLIUM_MARKET_SITE) : foliumMarketUrl(entry.name))}
                        className="st-t-fast inline-flex items-center gap-1 rounded-lg bg-[var(--st-fill)] px-2.5 py-1 text-[12px] text-[color:var(--st-t1)] hover:bg-[var(--st-fill2)]"
                    >
                        <ExternalLink size={13} />
                        {t(isAwesome ? 'mods.marketGoRepo' : 'mods.marketDownload')}
                    </button>
                )}
            </div>

            {installNotice && (
                <p className={`mt-1.5 text-[11px] leading-4 ${installNotice.kind === 'ok' ? 'text-[color:var(--st-ok)]' : 'text-[color:var(--st-warn)]'}`}>
                    {installNotice.text}
                </p>
            )}

            {open && (
                <div className="mt-2 space-y-1.5 border-t border-[var(--st-line)] pt-2">
                    <p className="whitespace-pre-wrap text-[12px] leading-5 text-[color:var(--st-t2)]">{entry.description}</p>
                    <DetailRow label={t('mods.marketCategory')} value={entry.category} />
                    {entry.tags.length > 0 && <DetailRow label={t('mods.marketTag')} value={entry.tags.join(' · ')} />}
                    <DetailRow label={t('mods.marketSize')} value={formatSize(entry.sizeKb)} />
                    <DetailRow label={t('mods.marketUpdated')} value={entry.updatedAt || '—'} />
                    {entry.digest && <DetailRow label={t('mods.marketDigest')} value={<span className="break-all font-mono text-[11px]">{entry.digest}</span>} />}
                    {entry.sourceUrl && (
                        <div className="pt-1">
                            <button
                                type="button"
                                onClick={() => void openExternalUrl(entry.sourceUrl as string)}
                                className="st-t-fast inline-flex items-center gap-1 rounded-lg bg-[var(--st-fill)] px-2.5 py-1 text-[12px] text-[color:var(--st-t1)] hover:bg-[var(--st-fill2)]"
                            >
                                <ExternalLink size={13} />
                                {t('mods.marketSourceRepo')}
                            </button>
                        </div>
                    )}
                    <p className="pt-1 text-[11px] leading-4 text-[color:var(--st-t3)]">{t('mods.marketTrustNote')}</p>
                </div>
            )}
        </div>
    );
};

const ModMarketPanel: React.FC = () => {
    const { t } = useTranslation();
    const [query, setQuery] = useState('');
    const [origin, setOrigin] = useState<FoliumOrigin | ''>('');
    const [category, setCategory] = useState('');
    const [tag, setTag] = useState('');
    const [limit, setLimit] = useState(PAGE_SIZE);
    const [communityEntries, setCommunityEntries] = useState<FoliumCatalogEntry[]>([]);

    useEffect(() => {
        let cancelled = false;
        void fetchCommunityCatalog().then(entries => {
            if (!cancelled) setCommunityEntries(entries);
        });
        return () => { cancelled = true; };
    }, []);

    const catalog = useMemo(() => [...communityEntries, ...FOLIUM_CATALOG], [communityEntries]);

    // 分类 chip 不能只写死内置 12 类：社区（qqgroup）目录用的是另一套分类
    // （动态背景/工具与增强/歌词样式/联网与协作/音源），写死会让社区条目在分类筛选下全部消失。
    // 这里按内置顺序打头、再并入目录里实际出现的分类，社区新增分类也能自动带出来。
    const categories = useMemo(() => {
        const seen = new Set<string>(FOLIUM_CATEGORIES);
        for (const entry of catalog) if (entry.category) seen.add(entry.category);
        return [...seen];
    }, [catalog]);

    const filtered = useMemo(() => {
        const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
        return catalog.filter(entry => {
            if (origin && entry.origin !== origin) return false;
            if (category && entry.category !== category) return false;
            if (tag && !entry.tags.includes(tag)) return false;
            if (words.length === 0) return true;
            const haystack = `${entry.name} ${entry.author} ${entry.description} ${entry.category} ${entry.tags.join(' ')}`.toLowerCase();
            return words.every(word => haystack.includes(word));
        });
    }, [catalog, query, origin, category, tag]);

    const reset = () => { setQuery(''); setOrigin(''); setCategory(''); setTag(''); setLimit(PAGE_SIZE); };

    return (
        <div className="space-y-3 text-left">
            <input
                type="search"
                value={query}
                onChange={event => { setQuery(event.target.value); setLimit(PAGE_SIZE); }}
                placeholder={t('mods.marketSearchPlaceholder')}
                aria-label={t('mods.marketSearch')}
                className={`${FIELD_CLASS} w-full px-3`}
            />

            <div className="space-y-1.5">
                <div className="flex items-center gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none]">
                    <span className="shrink-0 text-[11px] text-[color:var(--st-t3)]">{t('mods.marketOrigin')}</span>
                    <button type="button" className={chipClass(origin === '')} onClick={() => { setOrigin(''); setLimit(PAGE_SIZE); }}>{t('mods.marketFilterAll')}</button>
                    {ORIGINS.map(item => (
                        <button key={item} type="button" className={chipClass(origin === item)} onClick={() => { setOrigin(item); setLimit(PAGE_SIZE); }}>
                            {t(ORIGIN_KEY[item])}
                        </button>
                    ))}
                </div>
                <div className="flex items-center gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none]">
                    <span className="shrink-0 text-[11px] text-[color:var(--st-t3)]">{t('mods.marketCategory')}</span>
                    <button type="button" className={chipClass(category === '')} onClick={() => { setCategory(''); setLimit(PAGE_SIZE); }}>{t('mods.marketFilterAll')}</button>
                    {categories.map(item => (
                        <button key={item} type="button" className={chipClass(category === item)} onClick={() => { setCategory(item); setLimit(PAGE_SIZE); }}>{item}</button>
                    ))}
                </div>
                <div className="flex items-center gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none]">
                    <span className="shrink-0 text-[11px] text-[color:var(--st-t3)]">{t('mods.marketTag')}</span>
                    <button type="button" className={chipClass(tag === '')} onClick={() => { setTag(''); setLimit(PAGE_SIZE); }}>{t('mods.marketFilterAll')}</button>
                    {FOLIUM_TAGS.map(item => (
                        <button key={item} type="button" className={chipClass(tag === item)} onClick={() => { setTag(item); setLimit(PAGE_SIZE); }}>{item}</button>
                    ))}
                </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[color:var(--st-t3)]">
                <span>{t('mods.marketCount')} {filtered.length}</span>
                <button type="button" onClick={reset} className="st-t-fast hover:text-[color:var(--st-t1)]">{t('mods.marketReset')}</button>
            </div>

            {filtered.length === 0 ? (
                <div className={`${cardClass} px-3 py-6 text-center text-[13px] text-[color:var(--st-t3)]`}>{t('mods.marketEmpty')}</div>
            ) : (
                <div className="space-y-2">
                    {filtered.slice(0, limit).map(entry => <ModMarketCard key={entry.id} entry={entry} />)}
                </div>
            )}

            {filtered.length > limit && (
                <button
                    type="button"
                    onClick={() => setLimit(v => v + PAGE_SIZE)}
                    className="st-t-fast w-full rounded-lg bg-[var(--st-fill)] py-2 text-[13px] text-[color:var(--st-t1)] hover:bg-[var(--st-fill2)]"
                >
                    {t('mods.marketLoadMore')}
                </button>
            )}

            <div className="space-y-1 pt-1 text-[11px] leading-4 text-[color:var(--st-t3)]">
                <p>{t('mods.marketSourceNote', { source: FOLIUM_CATALOG_SOURCE })}</p>
                <p>{t('mods.marketCommunityNote', { source: COMMUNITY_CATALOG_SOURCE })}</p>
                <p>{t('mods.marketSignatureNote')}</p>
            </div>
        </div>
    );
};

export default ModMarketPanel;
