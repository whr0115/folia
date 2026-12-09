// src/services/gequbao/gequbaoLinks.ts
// 歌曲宝没有公开接口：登录、收藏、歌单都在它自己的网页里完成。
// 这里只负责把词带到搜索页，和打开站点本身；不假装能替用户登录或同步收藏。

const BASE = 'https://www.gequbao.com';

/** 歌曲宝的搜索结果页：/s/<关键词>。 */
export const gequbaoSearchUrl = (query: string): string =>
    BASE + '/s/' + encodeURIComponent(query.trim());

/** 站点首页右上角是「登录 / 注册」，登录后的菜单里是「我的收藏」。 */
export const gequbaoHomeUrl = (): string => BASE + '/';

/** 在浏览器里打开；Capacitor Browser 不可用时退回新窗口。 */
export const openGequbao = (url: string): void => {
    void (async () => {
        try {
            const { Browser } = await import('@capacitor/browser');
            await Browser.open({ url });
        } catch {
            try { window.open(url, '_blank', 'noopener,noreferrer'); } catch { /* 浏览器不可用就作罢 */ }
        }
    })();
};
