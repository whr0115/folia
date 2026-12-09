// src/services/gequbao/gequbaoClient.ts
// 歌曲宝的应用内客户端。接口全部来自真机抓包，字段按站点返回原样解析，不猜。
// 所有请求走 createNativeFetch：安卓上由原生 OkHttp 代发，不受 CORS 管。
// 登录回包的 Set-Cookie 自己收好、下次请求手动带上 —— 原生桥的 CookieJar 不保证跨次请求留着。

import { createNativeFetch } from '../nativeHttpFetch';

const BASE = 'https://www.gequbao.com';
const COOKIE_STORE_KEY = 'folia.gequbao.cookies';
const http = createNativeFetch();

const FORM_HEADERS: Record<string, string> = {
    'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
    'accept': 'application/json, text/javascript, */*; q=0.01',
    'x-requested-with': 'XMLHttpRequest',
    'origin': BASE,
    'referer': BASE + '/',
};

export type GequbaoSong = {
    musicId: string;
    title: string;
    author: string;
};

type JsonLike = { code?: number; msg?: string; data?: unknown; [key: string]: unknown };

/** 只留会话相关的两个 Cookie，别把统计站那串也存下来。 */
let cookieJar: Record<string, string> = (() => {
    try {
        const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(COOKIE_STORE_KEY) : null;
        const parsed = raw ? JSON.parse(raw) as Record<string, string> : {};
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch { return {}; }
})();

const cookieHeader = (): string => Object.entries(cookieJar)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');

const saveCookieJar = (): void => {
    try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(COOKIE_STORE_KEY, JSON.stringify(cookieJar));
    } catch { /* 存不下就只留在内存里，这一次会话照样带得上 */ }
};

/** 从 302 / 200 的响应里把会话 Cookie 摘出来。原生桥把 Set-Cookie 拼成了一个头。 */
const harvestCookies = (res: Response): void => {
    try {
        // 优先读普通头：Response 的 header guard 常常把 set-cookie 本身挡掉。
        const raw = res.headers.get('x-folia-set-cookie') || res.headers.get('set-cookie');
        if (!raw) return;
        // 头被挡干净时，退一步遍历（部分 WebView 实现仍允许 forEach 看到它）。
        let collected = raw;
        if (!/gequbao_session|remember_web_/.test(collected)) {
            res.headers.forEach((value, name) => {
                if (name.toLowerCase() === 'set-cookie') collected += ',' + value;
            });
        }
        let changed = false;
        for (const part of collected.split(/,(?=\s*[^;,=\s]+=)/)) {
            const first = part.split(';')[0];
            const eq = first.indexOf('=');
            if (eq <= 0) continue;
            const name = first.slice(0, eq).trim();
            const value = first.slice(eq + 1).trim();
            if (/^(gequbao_session|remember_web_)/.test(name) && value && value !== 'deleted') {
                cookieJar[name] = value;
                changed = true;
            }
        }
        if (changed) saveCookieJar();
    } catch { /* 头读不到时，原生侧自己的 CookieJar 也许还带着 */ }
};

const clearCookies = (): void => {
    cookieJar = {};
    saveCookieJar();
};

async function postForm(path: string, data: Record<string, string>): Promise<{ json: JsonLike | null; text: string; ok: boolean }> {
    const headers: Record<string, string> = { ...FORM_HEADERS };
    const cookie = cookieHeader();
    if (cookie) headers.cookie = cookie;
    const res = await http(BASE + path, {
        method: 'POST',
        headers,
        body: new URLSearchParams(data).toString(),
        redirect: 'follow',
    });
    harvestCookies(res);
    const text = await res.text();
    let json: JsonLike | null = null;
    try { json = JSON.parse(text) as JsonLike; } catch { /* 登录成功是 302 后的 HTML */ }
    return { json, text, ok: res.ok };
}

async function getText(path: string): Promise<string> {
    const headers: Record<string, string> = { accept: 'text/html,application/xhtml+xml', referer: BASE + '/' };
    const cookie = cookieHeader();
    if (cookie) headers.cookie = cookie;
    const res = await http(BASE + path, { method: 'GET', headers, redirect: 'follow' });
    harvestCookies(res);
    return res.text();
}

const decodeEntities = (value: string): string => value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');

const splitTitle = (raw: string): { title: string; author: string } => {
    const clean = decodeEntities(raw).trim();
    const parts = clean.split(' - ');
    if (parts.length >= 2) {
        const author = parts.pop()!.trim();
        return { title: parts.join(' - ').trim(), author };
    }
    return { title: clean, author: '' };
};

/** 登录：POST /member/auth/login，成功 302 到 /member（HTML 里带登出入口）。 */
export const gequbaoLogin = async (username: string, password: string, remember: boolean): Promise<boolean> => {
    // 不跟随重定向：会话 Cookie 只挂在那个 302 上，跟着跳到 /member 之后中间响应头就没了。
    const headers: Record<string, string> = { ...FORM_HEADERS };
    const cookie = cookieHeader();
    if (cookie) headers.cookie = cookie;
    const res = await http(BASE + '/member/auth/login', {
        method: 'POST',
        headers,
        body: new URLSearchParams({
            username: username.trim(),
            password,
            ...(remember ? { remember: 'on' } : {}),
        }).toString(),
        redirect: 'manual',
    });
    harvestCookies(res);
    const location = res.headers.get('location') || '';
    if (res.status === 301 || res.status === 302) {
        return /\/member(\?|$)/.test(location) || Object.keys(cookieJar).length > 0;
    }
    const text = await res.text();
    let json: JsonLike | null = null;
    try { json = JSON.parse(text) as JsonLike; } catch { /* 是 HTML */ }
    if (json && json.code === 1) return true;
    // 有的宿主忽略了 manual，照样跟到了 /member：登出入口在、登录表单不在就算成功。
    return res.ok && /\/member\/auth\/logout/.test(text) && !/id="login-form"/.test(text);
};

export const gequbaoLogout = async (): Promise<void> => {
    try { await getText('/member/auth/logout'); } catch { /* 忽略 */ }
    clearCookies();
};

/** 探活：能读出收藏列表就算登着。未登录时站点会回登录页或空响应。 */
export const gequbaoProbeLogin = async (): Promise<boolean> => {
    try {
        const list = await gequbaoFavoriteList('');
        return list !== null;
    } catch { return false; }
};

/** 我的收藏：POST /member/music/favorite-list，data.data[].music = { id, title, author }。 */
export const gequbaoFavoriteList = async (keyword: string, page = 1): Promise<GequbaoSong[] | null> => {
    const { json, ok } = await postForm('/member/music/favorite-list', {
        keyword: keyword || '',
        page: String(page),
    });
    if (!ok || !json || json.code !== 1) return null;
    const data = json.data as { data?: Array<{ music?: { id?: number | string; title?: string; author?: string } }> } | undefined;
    const rows = data?.data ?? [];
    return rows
        .map(row => row.music)
        .filter((music): music is { id: number | string; title: string; author: string } => Boolean(music && music.id != null))
        .map(music => ({
            musicId: String(music.id),
            title: String(music.title ?? ''),
            author: String(music.author ?? ''),
        }));
};

export const gequbaoSetFavorite = async (musicId: string, add: boolean): Promise<boolean> => {
    const { json, ok } = await postForm(add ? '/member/music/favorite-add' : '/member/music/favorite-delete', {
        music_id: musicId,
    });
    return ok && Boolean(json && json.code === 1);
};

/** 搜索：POST /api/s 拿结果页地址，GET 该页解析服务端渲染的歌曲行。 */
export const gequbaoSearch = async (keyword: string): Promise<GequbaoSong[]> => {
    const trimmed = keyword.trim();
    if (!trimmed) return [];
    const { json } = await postForm('/api/s', { keyword: trimmed });
    const data = json?.data as { u?: string } | undefined;
    const path = data?.u || '/s/' + encodeURIComponent(trimmed);
    const html = await getText(path);
    const seen = new Set<string>();
    const songs: GequbaoSong[] = [];
    const pattern = /href="\/music\/(\d+)"[^>]*title="([^"]+)"/g;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(html)) !== null) {
        const musicId = match[1];
        if (seen.has(musicId)) continue;
        seen.add(musicId);
        const { title, author } = splitTitle(match[2]);
        songs.push({ musicId, title, author });
    }
    return songs;
};

/** 取播放直链：详情页里的加密 id → POST /member/common-play-url。 */
export const gequbaoPlayUrl = async (musicId: string): Promise<string> => {
    const html = await getText('/music/' + musicId);
    const match = /eyJ[A-Za-z0-9+/=]{40,}/.exec(html);
    if (!match) return '';
    const { json } = await postForm('/member/common-play-url', { id: match[0], purpose: 'play' });
    const data = json?.data as { url?: string } | undefined;
    return typeof data?.url === 'string' ? data.url : '';
};

export const gequbaoDetailUrl = (musicId: string): string => BASE + '/music/' + musicId;
export const gequbaoLoginUrl = (): string => BASE + '/member/auth/login';
export const gequbaoHomeUrl = (): string => BASE + '/';
