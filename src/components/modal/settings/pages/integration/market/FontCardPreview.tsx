// src/components/modal/settings/pages/integration/market/FontCardPreview.tsx
//
// 字体卡片的预览：用字体本身渲染样文，不再调在线截图服务。
//
// 省内存是这里的第一约束：一个中文 TTF 有几 MB，12 张卡片全加载就是几十 MB
// 常驻 WebView。所以：
//   · 串行加载（同一时刻只下载一个字体）
//   · 只有滚动到视口里的卡片才加载
//   · 最多保留 4 个 FontFace，超出时把最久没用的从 document.fonts 里摘掉
//
// 直链是 jsDelivr，带 CORS；FontFace.load 在 Chromium 87 上可用。

import React, { useEffect, useRef, useState } from 'react';
import type { FontsCnItem } from '../../../../../../services/fontMarket/fontsNetCn';

interface FontCardPreviewProps {
    item: FontsCnItem;
    /** 用户输入的预览文字。 */
    text: string;
}

type LoadedFace = { family: string; face: FontFace; lastUsed: number };

const MAX_LOADED_FACES = 4;
const loaded = new Map<string, LoadedFace>();
const pending = new Map<string, Promise<string | null>>();
let queue: Promise<void> = Promise.resolve();

/** 摘掉最久没用的一个，释放它占的字体内存。 */
const evictOldest = (): void => {
    if (loaded.size < MAX_LOADED_FACES) return;
    let oldestId: string | null = null;
    let oldestTime = Infinity;
    for (const [id, entry] of loaded) {
        if (entry.lastUsed < oldestTime) {
            oldestTime = entry.lastUsed;
            oldestId = id;
        }
    }
    if (oldestId === null) return;
    const entry = loaded.get(oldestId);
    if (entry) {
        try {
            document.fonts.delete(entry.face);
        } catch {
            // 老 WebView 没有 delete 也不影响：最多多留一个字体在内存里。
        }
        loaded.delete(oldestId);
    }
};

/** 串行加载一款字体，返回可写进 CSS 的 family 名。 */
const loadFont = (id: string, url: string): Promise<string | null> => {
    const cached = loaded.get(id);
    if (cached) {
        cached.lastUsed = Date.now();
        return Promise.resolve(cached.family);
    }
    const inFlight = pending.get(id);
    if (inFlight) return inFlight;

    const task = new Promise<string | null>((resolve) => {
        // 串到队列尾巴：同一时刻只有一个字体在下载。
        queue = queue.then(async () => {
            try {
                const family = `folia-market-preview-${id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
                const face = new FontFace(family, `url("${url}")`, { style: 'normal', weight: '400' });
                await face.load();
                evictOldest();
                document.fonts.add(face);
                loaded.set(id, { family, face, lastUsed: Date.now() });
                resolve(family);
            } catch {
                resolve(null);
            } finally {
                pending.delete(id);
            }
        }).catch(() => {
            pending.delete(id);
            resolve(null);
        });
    });
    pending.set(id, task);
    return task;
};

const FontCardPreview: React.FC<FontCardPreviewProps> = ({ item, text }) => {
    const ref = useRef<HTMLDivElement | null>(null);
    const [family, setFamily] = useState<string | null>(null);
    const [failed, setFailed] = useState(false);
    const [visible, setVisible] = useState(false);

    useEffect(() => {
        const node = ref.current;
        if (!node) return;
        // 老 WebView 没有真正的 IntersectionObserver 时直接放行（清单只有 12 条，
        // 且有上面的 LRU 与串行队列兜着，不会一下撑爆内存）。
        if (typeof IntersectionObserver === 'undefined') {
            setVisible(true);
            return;
        }
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
                setVisible(true);
                observer.disconnect();
            }
        }, { rootMargin: '120px' });
        observer.observe(node);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        if (!visible || !item.fontUrl || failed) return;
        let disposed = false;
        void loadFont(item.id, item.fontUrl).then((result) => {
            if (disposed) return;
            if (result) setFamily(result);
            else setFailed(true);
        });
        return () => { disposed = true; };
    }, [visible, item.id, item.fontUrl, failed]);

    return (
        <div
            ref={ref}
            className="flex h-[54px] items-center justify-center overflow-hidden bg-white/90 px-1.5"
            title={item.license ? `${item.name} · ${item.license}` : item.name}
        >
            {family ? (
                <span
                    className="truncate text-[19px] leading-[1.3] text-[#18181b]"
                    style={{ fontFamily: `"${family}", serif` }}
                >
                    {text.trim() || '永风起时花落无声'}
                </span>
            ) : (
                <span className="truncate text-[11px] text-[#71717a]">
                    {failed ? item.name : '预览载入中…'}
                </span>
            )}
        </div>
    );
};

export default FontCardPreview;
