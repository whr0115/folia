import { useEffect, useRef } from 'react';
import type { SongResult } from '../types';
import { isCapacitorIOS } from '../platform/runtime';
import { addIosRemoteListener, nativePlayer } from '../services/playbackEngine/nativePlayerPlugin';
import { getProviderSongMetadata, getSongAlbumLabel, getSongArtistLabel } from '../services/onlineMusic/songMetadata';
import { getPlaybackSongKey } from '../utils/appPlaybackGuards';
import { getMirrorDurationMs } from '../utils/queueMirrorEntry';

// src/hooks/useIosNowPlayingBridge.ts
//
// iOS 的锁屏 / 控制中心 / 耳机线控。
//
// 播放、暂停、拖动进度由原生 AVPlayer 直接执行，再把状态事件发回 Web（见
// FoliaIosPlayerCoordinator）；这里只做两件 Web 才能做的事：
//   · 把当前歌曲的标题 / 歌手 / 封面推给系统（封面由原生按地址下载，JS 不过图）；
//   · 收到「上一首 / 下一首」时改队列 —— 队列只在 Web 里。
//
// Android 不走这里：那边由 FoliaPlayback 前台服务与队列镜像负责（useCapacitorPlaybackBridge）。

type UseIosNowPlayingBridgeOptions = {
    currentSong: SongResult | null;
    /** 界面当前用的封面地址（可能是 blob:，那种原生下载不了，会回落到歌曲原始地址）。 */
    coverUrl: string | null;
    /**
     * 当前这首是否真的由原生 AVPlayer 接手。
     * 回落 `<audio>` 的歌（blob: 本地曲）没有原生 item，推上去的锁屏按钮会全部打空，
     * 这时清掉 Now Playing，交给 Web 的 mediaSession（只在非 iOS 启用）。
     */
    active: boolean;
    onNext: () => void;
    onPrevious: () => void;
};

/** 只有原生能直接下载的地址才交给 Now Playing；blob / data 只活在 WebView 里。 */
const nativeArtworkUrl = (value: string | null | undefined): string => {
    const url = String(value || '').trim();
    if (!url || url.startsWith('blob:') || url.startsWith('data:')) return '';
    return url;
};

export const useIosNowPlayingBridge = ({
    currentSong,
    coverUrl,
    active,
    onNext,
    onPrevious,
}: UseIosNowPlayingBridgeOptions): void => {
    const enabled = isCapacitorIOS();
    const callbacksRef = useRef({ onNext, onPrevious });
    callbacksRef.current = { onNext, onPrevious };

    // 系统媒体键：上一首 / 下一首要改 Web 的队列。
    useEffect(() => {
        if (!enabled) return undefined;
        let dispose: { remove?: () => Promise<void> | void } | undefined;
        let cancelled = false;
        void addIosRemoteListener(({ command }) => {
            if (command === 'next') callbacksRef.current.onNext();
            else if (command === 'previous') callbacksRef.current.onPrevious();
        }).then((handle) => {
            if (cancelled) void handle.remove?.();
            else dispose = handle;
        }).catch(() => undefined);
        return () => {
            cancelled = true;
            void dispose?.remove?.();
        };
    }, [enabled]);

    // 元数据：切歌 / 封面变化时更新一次；原生没接手当前这首时不推。
    useEffect(() => {
        if (!enabled) return;
        if (!currentSong || !active) {
            void nativePlayer.clearNowPlaying().catch(() => undefined);
            return;
        }
        const originalCoverUrl = getProviderSongMetadata(currentSong).coverUrl || '';
        const artworkUrl = nativeArtworkUrl(coverUrl) || nativeArtworkUrl(originalCoverUrl) || null;
        void nativePlayer.updateNowPlaying({
            title: currentSong.name || '',
            artist: getSongArtistLabel(currentSong) || '',
            album: getSongAlbumLabel(currentSong) || '',
            artworkUrl,
            durationMs: getMirrorDurationMs(currentSong),
            songKey: getPlaybackSongKey(currentSong),
        }).catch((error) => {
            console.warn('[IosNowPlaying] 更新锁屏信息失败', error);
        });
    }, [active, enabled, currentSong, coverUrl]);
};
