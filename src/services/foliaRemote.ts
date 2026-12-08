import React from 'react';
import { usePlaybackStore } from '../stores/usePlaybackStore';
import { useSearchNavigationStore } from '../stores/useSearchNavigationStore';
import { useOnlineProviderAccountStore } from '../stores/useOnlineProviderAccountStore';
import { useRemoteUiStore } from '../stores/useRemoteUiStore';
import { omni } from './onlineMusic/omni';

// src/services/foliaRemote.ts
// 网页版 Folia 的桥：手机上那个应用既是播放器，也是一个小小的局域网服务。
// 浏览器那一页只做两件事——读这里推过去的状态快照，把点过的按钮写成指令。
// 所以搜索、点歌、收藏、歌词全走应用本体已有的链路，网页不另起一套。

type NativeRemote = {
    foliaRemotePrepare?: () => Promise<{ port?: number; lanIp?: string }>;
    foliaRemoteStop?: () => Promise<unknown>;
    foliaRemotePush?: (options: { snapshot: string }) => Promise<unknown>;
    foliaRemotePoll?: () => Promise<{ commands?: string }>;
};

const native = (): NativeRemote | null => {
    if (typeof window === 'undefined') return null;
    const capacitor = (window as unknown as { Capacitor?: { Plugins?: Record<string, unknown> } }).Capacitor;
    return (capacitor?.Plugins?.FoliaNative ?? null) as NativeRemote | null;
};

export type RemoteCommand = {
    type: string;
    query?: string;
    index?: number;
    id?: string;
    value?: number;
    mode?: string;
};

/** 把应用里此刻的样子压成一份纯 JSON，交给网页去画。字段一律防御式读，缺了就给空值，不让桥把应用带崩。 */
const buildSnapshot = (model: Record<string, unknown>, positionMs: number, volume: number): Record<string, unknown> => {
    const p = usePlaybackStore.getState() as unknown as Record<string, unknown>;
    const s = useSearchNavigationStore.getState() as unknown as Record<string, unknown>;
    const a = useOnlineProviderAccountStore.getState() as unknown as Record<string, unknown>;

    const providerId = String(a.activeProviderId ?? 'netease');
    let providerLabel = providerId;
    try {
        providerLabel = String(omni.getProviderLabel(providerId as never) ?? providerId);
    } catch {
        // 平台注册表还没准备好时用 id 顶上。
    }

    const rawSong = (p.currentSong ?? model.displaySong ?? null) as Record<string, unknown> | null;
    const song = rawSong ? {
        id: String(rawSong.id ?? rawSong.mediaId ?? ''),
        title: String(rawSong.title ?? rawSong.name ?? '未知歌曲'),
        artist: String(rawSong.artist ?? rawSong.artists ?? (rawSong.artistName as string) ?? ''),
        cover: String(rawSong.coverUrl ?? rawSong.cover ?? rawSong.picUrl ?? ''),
        durationMs: Number(rawSong.duration ?? rawSong.durationMs ?? p.duration ?? 0) || 0,
    } : null;

    const stateText = String(p.playerState ?? model.displayPlayerState ?? '').toLowerCase();
    const playing = stateText === 'playing' || stateText === '1' || stateText === '2';

    const queueRaw = (p.playQueue ?? model.playQueue ?? []) as unknown[];
    const queue = (Array.isArray(queueRaw) ? queueRaw : []).slice(0, 80).map((item) => {
        const t = (item ?? {}) as Record<string, unknown>;
        return {
            id: String(t.id ?? t.mediaId ?? ''),
            title: String(t.title ?? t.name ?? '未知歌曲'),
            artist: String(t.artist ?? t.artists ?? ''),
        };
    });

    const resultsRaw = (s.searchResults ?? []) as unknown[];
    const results = (Array.isArray(resultsRaw) ? resultsRaw : []).slice(0, 60).map((item) => {
        const t = (item ?? {}) as Record<string, unknown>;
        return {
            id: String(t.id ?? t.mediaId ?? ''),
            title: String(t.title ?? t.name ?? '未知歌曲'),
            artist: String(t.artist ?? t.artists ?? ''),
        };
    });

    const lyricRaw = (p.lyrics ?? {}) as Record<string, unknown>;
    const linesRaw = (lyricRaw.lines ?? lyricRaw.lyrics ?? []) as unknown[];
    const lines = (Array.isArray(linesRaw) ? linesRaw : []).slice(0, 240).map((item) => {
        const t = (item ?? {}) as Record<string, unknown>;
        return { time: Number(t.time ?? t.start ?? 0) || 0, text: String(t.text ?? t.content ?? t.line ?? '') };
    });

    // 收藏与歌单从账户摘要里取：没登录时给空列表，网页会显示对应的引导，不报错。
    const accounts = (a.accounts ?? {}) as Record<string, Record<string, unknown>>;
    const account = accounts[providerId] ?? {};
    const likedRaw = (account.likedSongIds ?? []) as unknown[];
    const favorites = (Array.isArray(likedRaw) ? likedRaw : []).slice(0, 200).map((id, i) => ({
        id: String(id),
        title: String(queue.find(q => q.id === String(id))?.title ?? results.find(r => r.id === String(id))?.title ?? ('收藏的歌 ' + (i + 1))),
        artist: String(queue.find(q => q.id === String(id))?.artist ?? ''),
    }));

    let playlists: Array<{ id: string; name: string; count: string }> = [];
    try {
        const summaries = omni.getProviderSummaries() as unknown as Array<Record<string, unknown>>;
        const active = summaries.find(item => String(item.providerId) === providerId) ?? {};
        const collections = (active.collections ?? []) as Array<Record<string, unknown>>;
        playlists = collections.slice(0, 80).map(item => ({
            id: String(item.id ?? ''),
            name: String(item.name ?? item.title ?? '未命名歌单'),
            count: String(item.trackCount ?? item.count ?? ''),
        }));
    } catch {
        // 摘要接口在某些启动阶段还没就绪。
    }

    return {
        v: 1,
        ts: Date.now(),
        mode: useRemoteUiStore.getState().mode,
        provider: providerId,
        providerLabel,
        song,
        playing,
        positionMs,
        durationMs: Number(p.duration ?? 0) || 0,
        volume,
        queue,
        favorites,
        playlists,
        lyrics: { lines, index: Number(p.currentLineIndex ?? -1) || -1 },
        search: {
            query: String(s.submittedQuery ?? s.searchQuery ?? ''),
            loading: Boolean(s.isSearching),
            results,
        },
        status: 'ok',
    };
};

const applyCommand = (cmd: RemoteCommand, model: Record<string, unknown>): number | null => {
    const m = model;
    const call = (name: string, ...args: unknown[]) => {
        const fn = m[name];
        if (typeof fn === 'function') {
            try { (fn as (...a: unknown[]) => unknown)(...args); } catch { /* 单个动作失败不影响桥 */ }
        }
    };
    switch (cmd.type) {
        case 'toggle': call('togglePlay'); return null;
        case 'next': call('handleNextTrack'); return null;
        case 'prev': call('handlePrevTrack'); return null;
        case 'volume': call('handlePreviewVolume', Number(cmd.value)); return null;
        case 'seek': {
            call('seekMainAudio', (Number(cmd.value) || 0) / 1000);
            return Number(cmd.value) || 0;
        }
        case 'search': {
            const store = useSearchNavigationStore.getState();
            const providerId = String((useOnlineProviderAccountStore.getState() as unknown as Record<string, unknown>).activeProviderId ?? 'netease');
            void store.submitSearch({
                query: String(cmd.query ?? ''),
                sourceTab: providerId as never,
                kind: 'song' as never,
                deps: { localSongs: [], t: (_key: string, fallback?: string) => fallback ?? '' } as never,
                returnView: 'home' as never,
            }).catch(() => undefined);
            return null;
        }
        case 'playSearch': {
            const results = (useSearchNavigationStore.getState().searchResults ?? []) as unknown[];
            const song = results[Number(cmd.index) ?? -1];
            if (song) call('playSong', song);
            return null;
        }
        case 'queuePlay': {
            const p = usePlaybackStore.getState() as unknown as Record<string, unknown>;
            const queue = (p.playQueue ?? []) as unknown[];
            const song = queue[Number(cmd.index) ?? -1];
            if (song) call('playSong', song, queue);
            return null;
        }
        case 'playById': {
            const p = usePlaybackStore.getState() as unknown as Record<string, unknown>;
            const s = useSearchNavigationStore.getState();
            const pool = [
                ...((p.playQueue ?? []) as unknown[]),
                ...((s.searchResults ?? []) as unknown[]),
            ];
            const song = pool.find(item => String((item as Record<string, unknown>)?.id ?? '') === String(cmd.id));
            if (song) call('playSong', song);
            return null;
        }
        case 'openPlaylist': {
            // 歌单里的歌由应用自己去拉；网页端这一步先把搜索框带过去，避免另起一套集合页。
            const store = useSearchNavigationStore.getState();
            store.setSearchQuery('');
            return null;
        }
        case 'like': call('handleLike'); return null;
        case 'setMode': useRemoteUiStore.getState().setMode(cmd.mode === 'web' ? 'web' : 'app'); return null;
        default: return null;
    }
};

/**
 * 挂在 App 顶层：选「网页」时把本地服务拉起来，定时推状态、收指令。
 * 选「应用本体」时只做收尾，不占端口、不发轮询。
 */
export const useFoliaRemoteBridge = (model: unknown): void => {
    const mode = useRemoteUiStore(state => state.mode);
    const modelRef = React.useRef(model);
    modelRef.current = model;

    React.useEffect(() => {
        const setServer = useRemoteUiStore.getState().setServer;
        if (mode !== 'web') {
            void native()?.foliaRemoteStop?.().catch(() => undefined);
            setServer('', false);
            return;
        }
        const plugin = native();
        if (!plugin?.foliaRemotePrepare) {
            setServer('', false, '这台设备没有网页服务，请重装新包');
            return;
        }
        let alive = true;
        let positionMs = 0;
        let volume = 0.8;
        let lastSongId = '';
        let pushTimer: ReturnType<typeof setInterval> | undefined;
        let pollTimer: ReturnType<typeof setInterval> | undefined;

        void plugin.foliaRemotePrepare().then((info) => {
            if (!alive) return;
            const port = Number(info?.port ?? 0);
            const host = String(info?.lanIp ?? '');
            if (!port) {
                setServer('', false, '服务没起来，切回应用本体再试一次');
                return;
            }
            const address = 'http://' + (host || '127.0.0.1') + ':' + port + '/folia/';
            setServer(address, true);

            const push = () => {
                const snapshot = buildSnapshot(modelRef.current as Record<string, unknown>, positionMs, volume);
                const songId = String((snapshot.song as Record<string, unknown> | null)?.id ?? '');
                if (songId !== lastSongId) { lastSongId = songId; positionMs = 0; }
                void plugin.foliaRemotePush?.({ snapshot: JSON.stringify(snapshot) }).catch(() => undefined);
            };
            const poll = () => {
                void plugin.foliaRemotePoll?.().then((res) => {
                    let commands: RemoteCommand[] = [];
                    try { commands = JSON.parse(res?.commands ?? '[]') || []; } catch { commands = []; }
                    for (const cmd of commands) {
                        if (!cmd || typeof cmd.type !== 'string') continue;
                        if (cmd.type === 'volume') volume = Number(cmd.value) ?? volume;
                        const seeked = applyCommand(cmd, modelRef.current as Record<string, unknown>);
                        if (seeked !== null) positionMs = seeked;
                    }
                }).catch(() => undefined);
            };
            push();
            pushTimer = setInterval(() => {
                const snap = buildSnapshot(modelRef.current as Record<string, unknown>, positionMs, volume);
                if (snap.playing) positionMs += 900;
                void plugin.foliaRemotePush?.({ snapshot: JSON.stringify(snap) }).catch(() => undefined);
            }, 900);
            pollTimer = setInterval(poll, 400);
            poll();
        }).catch((error: unknown) => {
            if (alive) setServer('', false, String((error as { message?: string })?.message ?? '服务没起来'));
        });

        return () => {
            alive = false;
            if (pushTimer) clearInterval(pushTimer);
            if (pollTimer) clearInterval(pollTimer);
            void plugin.foliaRemoteStop?.().catch(() => undefined);
        };
    }, [mode]);
};
