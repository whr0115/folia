import React from 'react';
import { useOnlineProviderAccountStore } from '../../../stores/useOnlineProviderAccountStore';
import { createOnlineGridViewCollection } from './gridViewCollectionAdapters';
import type { GridViewCollectionDescriptor } from './gridViewCollectionAdapters';
import type { HomeSurfaceProps } from './homeSurfaceTypes';

// src/components/app/home/HomeQuickBar.tsx
// 首页常驻的快捷条：一个直接用当前平台搜歌的搜索框，和「我喜欢」的一级入口。
// 入口只是把已有的搜索 / 集合动作摆到第一屏，不另起一套搜索或收藏。

type Props = {
    surfaceProps: HomeSurfaceProps;
    onOpenCollection: (collection: GridViewCollectionDescriptor) => void;
};

const HomeQuickBar: React.FC<Props> = ({ surfaceProps, onOpenCollection }) => {
    const providerId = useOnlineProviderAccountStore(state => state.activeProviderId);
    const [query, setQuery] = React.useState('');

    const submit = (event: React.FormEvent) => {
        event.preventDefault();
        const trimmed = query.trim();
        if (!trimmed) return;
        try {
            surfaceProps.onSearchCommitted?.(trimmed, providerId as never);
        } catch {
            // 首页 surface 还没接好时别把整页带崩。
        }
    };

    const openLiked = () => {
        try {
            const playlists = (surfaceProps.playlists ?? []) as Array<Record<string, unknown>>;
            const liked = playlists.find(item => {
                const name = String(item?.name ?? item?.title ?? '').toLowerCase();
                const type = String(item?.type ?? '').toLowerCase();
                return type === 'favorite' || type === 'liked' || /喜欢|心动|liked|favorite/i.test(name);
            });
            if (!liked) return;
            onOpenCollection(createOnlineGridViewCollection(liked, providerId as never) as never);
        } catch {
            // 没读到「我喜欢」时按钮安静地不动，不弹错。
        }
    };

    return (
        <form onSubmit={submit} style={{
            position: 'absolute', top: 12, left: '50%', transform: 'translateX(-50%)',
            zIndex: 30, display: 'flex', alignItems: 'center', gap: 8,
            width: 'min(520px, calc(100% - 32px))', boxSizing: 'border-box',
            padding: '7px 8px 7px 14px', borderRadius: 999,
            background: 'rgba(20, 16, 34, .74)', border: '1px solid rgba(255,255,255,.14)',
            backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)',
            boxShadow: '0 8px 26px rgba(0,0,0,.28)', pointerEvents: 'auto',
        }}>
            <input
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder="搜当前平台的歌…"
                aria-label="搜索歌曲"
                style={{
                    flex: 1, minWidth: 0, border: 0, outline: 0, background: 'transparent',
                    color: '#f2eefb', fontSize: 13, fontFamily: 'inherit',
                }}
            />
            <button type="button" onClick={openLiked} style={{
                flex: '0 0 auto', border: 0, borderRadius: 999, padding: '6px 12px',
                background: 'rgba(178,140,255,.18)', color: '#d9c9ff', fontSize: 12, cursor: 'pointer',
            }}>
                我喜欢
            </button>
            <button type="submit" style={{
                flex: '0 0 auto', border: 0, borderRadius: 999, padding: '6px 14px',
                background: 'linear-gradient(135deg,#b28cff,#6ee7d0)', color: '#140f24',
                fontSize: 12, fontWeight: 700, cursor: 'pointer',
            }}>
                搜索
            </button>
        </form>
    );
};

export default HomeQuickBar;
