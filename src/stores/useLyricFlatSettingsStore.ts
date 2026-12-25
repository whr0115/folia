import { create } from 'zustand';

// src/stores/useLyricFlatSettingsStore.ts
// 播放页歌词的「扁平化」：去掉发光，渐变染色的字改成纯色。
//
// 歌词的画法按可视化模式分在好几个渲染器里（每个模式都有自己的一套高亮、光晕和渐变），
// 逐个去读开关既改不完也容易漏，所以这里只负责把开关写到 <html data-lyric-flat>，
// 具体长什么样由 CSS 在一个作用域内统一覆盖 —— 见 index.css 里那段。

const LYRICS_FLAT_KEY = 'folia_lyrics_flat';

export type LyricFlatSettingsState = {
    flatLyrics: boolean;
    setFlatLyrics: (enabled: boolean) => void;
};

// lite-extreme：歌词扁平化写死开启，忽略 localStorage 旧值。
// 逐帧变化的 text-shadow / drop-shadow 半径会让 Chromium 为每个字不断新建 glyph strike，
// 在 WebView 上这是播放页最主要的卡顿与掉帧来源；扁平化一次关掉 DOM 与 canvas 两条发光路径
// （见 index.css 的 [data-lyric-flat] 段与 utils/glowBlurQuantize.ts），字只需栅格一次。
// 精简分支没有提供这个开关的 UI，所以像云服务地址一样固定下来，不再允许用户关掉。
export const useLyricFlatSettingsStore = create<LyricFlatSettingsState>(() => ({
    flatLyrics: true,
    setFlatLyrics: () => {
        // 写死开启：忽略任何写入，保持扁平化。
    },
}));

/**
 * 把开关写到本 document 的 `<html data-lyric-flat>` 上。
 *
 * 导出出来是因为**每个 document 都要自己挂一次**：叠层页面（wallpaper.html）、
 * 遥控窗口都是独立的 WebView / BrowserWindow，各自有一份 <html>，
 * 而 CSS 认的是自己那一份。只依赖"模块顶层执行时同步"的话，
 * 只要那个窗口的组件树里没人用到这个 store，模块就不会被加载 ——
 * 属性永远挂不上，用户看到的就是「扁平开关对那个窗口无效」。
 */
export const syncLyricFlatAttribute = (enabled: boolean): void => {
    if (typeof document === 'undefined' || !document.documentElement) return;
    if (enabled) {
        document.documentElement.setAttribute('data-lyric-flat', '1');
    } else {
        document.documentElement.removeAttribute('data-lyric-flat');
    }
};

syncLyricFlatAttribute(useLyricFlatSettingsStore.getState().flatLyrics);
useLyricFlatSettingsStore.subscribe(state => syncLyricFlatAttribute(state.flatLyrics));
