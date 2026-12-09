// src/services/gequbao/gequbaoLinks.ts
// 应用内的登录、收藏与搜索走 gequbaoClient；这里只留「在浏览器里打开」的入口，
// 给会话没建立起来时兜底用。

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
