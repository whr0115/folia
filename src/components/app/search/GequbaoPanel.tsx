import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { UnifiedSong } from '../../../types';
import { proxyNativeRemoteAudioUrl } from '../../../services/nativeRemoteAudio';
import {
    gequbaoDetailUrl,
    gequbaoFavoriteList,
    gequbaoLogin,
    gequbaoLoginUrl,
    gequbaoLogout,
    gequbaoPlayUrl,
    gequbaoProbeLogin,
    gequbaoSearch,
    gequbaoSetFavorite,
    type GequbaoSong,
} from '../../../services/gequbao/gequbaoClient';

// src/components/app/search/GequbaoPanel.tsx
// 歌曲宝那一栏：登录填在这儿，「我喜欢」和搜索结果直接列在应用里，点 ▶ 直接放。
// 样式沿用搜索页已有的控件，不另起一套视觉。

type GequbaoPanelProps = {
    onOpenUrl: (url: string) => void;
    /** 搜索页本来就有的「播放这一首」回调，直接复用，不另造一条播放链路。 */
    onPlayTrack?: (track: UnifiedSong) => void;
};

const GequbaoPanel: React.FC<GequbaoPanelProps> = ({ onOpenUrl, onPlayTrack }) => {
    const { t } = useTranslation();
    const [tab, setTab] = useState<'search' | 'favorites'>('search');
    const [query, setQuery] = useState('');
    const [results, setResults] = useState<GequbaoSong[]>([]);
    const [favorites, setFavorites] = useState<GequbaoSong[]>([]);
    const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [remember, setRemember] = useState(true);
    const [pendingId, setPendingId] = useState('');
    const [playingId, setPlayingId] = useState('');

    const favoriteIds = useMemo(() => new Set(favorites.map(song => song.musicId)), [favorites]);

    const loadFavorites = useCallback(async (): Promise<GequbaoSong[] | null> => {
        const list = await gequbaoFavoriteList('');
        if (list) setFavorites(list);
        return list;
    }, []);

    useEffect(() => {
        let alive = true;
        void (async () => {
            const ok = await gequbaoProbeLogin();
            if (!alive) return;
            setLoggedIn(ok);
            if (ok) await loadFavorites();
        })();
        return () => { alive = false; };
    }, [loadFavorites]);

    const submitLogin = useCallback(async (event: React.FormEvent) => {
        event.preventDefault();
        if (!username.trim() || !password || busy) return;
        setBusy(true);
        setError('');
        try {
            const ok = await gequbaoLogin(username, password, remember);
            if (ok) {
                setLoggedIn(true);
                setPassword('');
                await loadFavorites();
            } else {
                setError(t('gequbao.loginFailed'));
            }
        } catch {
            setError(t('gequbao.loginFailed'));
        } finally {
            setBusy(false);
        }
    }, [busy, loadFavorites, password, remember, t, username]);

    const submitSearch = useCallback(async (event: React.FormEvent) => {
        event.preventDefault();
        const word = query.trim();
        if (!word || busy) return;
        setBusy(true);
        setError('');
        setTab('search');
        try {
            setResults(await gequbaoSearch(word));
            if (loggedIn) await loadFavorites();
        } catch {
            setError(t('gequbao.noResults'));
        } finally {
            setBusy(false);
        }
    }, [busy, loadFavorites, loggedIn, query, t]);

    const toggleFavorite = useCallback(async (song: GequbaoSong) => {
        if (!loggedIn || pendingId) return;
        setPendingId(song.musicId);
        const add = !favoriteIds.has(song.musicId);
        try {
            const ok = await gequbaoSetFavorite(song.musicId, add);
            if (!ok) {
                setError(t('gequbao.notLoggedIn'));
                return;
            }
            setFavorites(prev => add
                ? [{ musicId: song.musicId, title: song.title, author: song.author }, ...prev]
                : prev.filter(item => item.musicId !== song.musicId));
        } catch {
            setError(t('gequbao.notLoggedIn'));
        } finally {
            setPendingId('');
        }
    }, [favoriteIds, loggedIn, pendingId, t]);

    /**
     * 点歌：详情页里的加密 id → 酷我直链 → 本机回环代理（CDN 不给 ACAO，<audio> 会挂）
     * → 交给搜索页原本的 onPlayTrack，主播放链路照常跑，不另起一套播放器。
     */
    const playSong = useCallback(async (song: GequbaoSong) => {
        if (!onPlayTrack || playingId) return;
        setPlayingId(song.musicId);
        setError('');
        try {
            const raw = await gequbaoPlayUrl(song.musicId);
            if (!raw) {
                setError(t('gequbao.playFailed'));
                return;
            }
            const audioUrl = await proxyNativeRemoteAudioUrl(raw, { allowAnyHost: true }) || raw;
            const track: UnifiedSong = {
                id: 'gequbao:' + song.musicId,
                name: song.title,
                artists: song.author ? [{ id: song.author, name: song.author }] : [],
                album: { id: 'gequbao', name: t('gequbao.title') },
                durationMs: 0,
                sourceRef: {
                    kind: 'online',
                    providerId: 'gequbao',
                    mediaId: song.musicId,
                    providerData: { gequbao: true },
                },
                directAudioUrl: audioUrl,
            };
            onPlayTrack(track);
        } catch {
            setError(t('gequbao.playFailed'));
        } finally {
            setPlayingId('');
        }
    }, [onPlayTrack, playingId, t]);

    const doLogout = useCallback(async () => {
        await gequbaoLogout();
        setLoggedIn(false);
        setFavorites([]);
    }, []);

    const rows = tab === 'favorites' ? favorites : results;

    return (
        <div className="flex h-full flex-col gap-4" style={{ color: 'inherit' }}>
            <div className="flex flex-wrap items-center gap-3">
                <button
                    type="button"
                    className={`search-flat-button ${tab === 'search' ? 'is-active' : ''}`}
                    onClick={() => setTab('search')}
                >
                    {t('gequbao.tabSearch')}
                </button>
                <button
                    type="button"
                    className={`search-flat-button ${tab === 'favorites' ? 'is-active' : ''}`}
                    onClick={() => setTab('favorites')}
                >
                    {t('gequbao.tabFavorites')}
                </button>
                <span className="text-xs opacity-55">
                    {loggedIn === null ? '' : loggedIn ? t('gequbao.loggedIn') : t('gequbao.notLoggedIn')}
                </span>
                {loggedIn && (
                    <button type="button" className="search-flat-button" onClick={() => void doLogout()}>
                        {t('gequbao.logout')}
                    </button>
                )}
            </div>

            {!loggedIn && (
                <form onSubmit={submitLogin} className="flex max-w-md flex-col gap-3">
                    <p className="text-sm font-semibold opacity-70">{t('gequbao.loginTitle')}</p>
                    <p className="text-xs leading-relaxed opacity-55">{t('gequbao.loginHint')}</p>
                    <input
                        className="search-field"
                        value={username}
                        onChange={event => setUsername(event.target.value)}
                        placeholder={t('gequbao.username')}
                        autoComplete="username"
                    />
                    <input
                        className="search-field"
                        type="password"
                        value={password}
                        onChange={event => setPassword(event.target.value)}
                        placeholder={t('gequbao.password')}
                        autoComplete="current-password"
                    />
                    <label className="flex items-center gap-2 text-xs opacity-70">
                        <input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} />
                        {t('gequbao.remember')}
                    </label>
                    <div className="flex flex-wrap gap-3">
                        <button type="submit" className="search-flat-button" disabled={busy || !username.trim() || !password}>
                            {t('gequbao.loginSubmit')}
                        </button>
                        <button type="button" className="search-flat-button" onClick={() => onOpenUrl(gequbaoLoginUrl())}>
                            {t('gequbao.browserFallback')}
                        </button>
                    </div>
                </form>
            )}

            {loggedIn && (
                <form onSubmit={submitSearch} className="flex items-center gap-3">
                    <input
                        className="search-field flex-1"
                        value={query}
                        onChange={event => setQuery(event.target.value)}
                        placeholder={t('gequbao.searchPlaceholder')}
                    />
                    <button type="submit" className="search-flat-button" disabled={busy || !query.trim()}>
                        {t('gequbao.tabSearch')}
                    </button>
                </form>
            )}

            {error && <p className="text-xs opacity-70">{error}</p>}
            {busy && <p className="text-xs opacity-55">{t('gequbao.searching')}</p>}
            {playingId && <p className="text-xs opacity-55">{t('gequbao.resolving')}</p>}

            {!busy && rows.length > 0 && (
                <p className="text-xs opacity-55">{t('gequbao.count', { n: rows.length })}</p>
            )}
            {!busy && rows.length === 0 && tab === 'favorites' && loggedIn && (
                <p className="text-xs opacity-55">{t('gequbao.favoritesEmpty')}</p>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto">
                {rows.map(song => (
                    <div key={song.musicId} className="flex items-center gap-3 py-2" style={{ borderBottom: '1px solid rgba(128,128,128,0.18)' }}>
                        {onPlayTrack && (
                            <button
                                type="button"
                                className="search-flat-button"
                                disabled={playingId === song.musicId}
                                onClick={() => void playSong(song)}
                                aria-label={t('gequbao.play')}
                            >
                                ▶
                            </button>
                        )}
                        <button
                            type="button"
                            className="min-w-0 flex-1 text-left"
                            onClick={() => onOpenUrl(gequbaoDetailUrl(song.musicId))}
                        >
                            <span className="block truncate text-sm font-semibold">{song.title}</span>
                            {song.author && <span className="block truncate text-xs opacity-55">{song.author}</span>}
                        </button>
                        {loggedIn && (
                            <button
                                type="button"
                                className="search-flat-button"
                                disabled={pendingId === song.musicId}
                                onClick={() => void toggleFavorite(song)}
                                aria-label={favoriteIds.has(song.musicId) ? '♥' : '♡'}
                            >
                                {favoriteIds.has(song.musicId) ? '♥' : '♡'}
                            </button>
                        )}
                    </div>
                ))}
            </div>

            <p className="text-xs leading-relaxed opacity-45">{t('gequbao.openDetail')}</p>
        </div>
    );
};

export default GequbaoPanel;
