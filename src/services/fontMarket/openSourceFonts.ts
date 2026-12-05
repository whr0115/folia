// src/services/fontMarket/openSourceFonts.ts
//
// 字体市场的**本地开源清单**。
//
// 为什么换掉原来那条链路：字体天下（fonts.net.cn）的目录里有大量商业字库，
// 下载接口会回 FontDownloadPurchaseRequired / FontDownloadLicenseRequired，
// 少数能下的又是十几 MB 起步的整包 zip，WebView 侧经常在下载或过桥时失败。
//
// 这里只收录 12 款可自由使用的字体，全部 OFL 授权，直链由 jsDelivr 提供
// （Google Fonts 仓库与霞鹜文楷 Lite 仓库），不经过任何授权接口、不需要会话、
// 不带 zip 解压。文件是单字重 TTF：网页侧 FontFace 与安卓原生 Typeface 都认，
// 所以「应用内歌词」和「桌面/状态栏歌词」两端都能照常生效。
//
// 体积说明：中文单字重 TTF 约数 MB，拉丁等宽 TTF 只有几百 KB —— 相比原来
// 动辄十几 MB 的整包，已经不属于「包太大下不了」。所有地址都逐个用 HEAD 验过。
//
// 授权详情见各字体仓库的 OFL.txt；OFL 允许商用、允许改作、允许再分发，
// 唯一要求是改作后不得再用保留字体名，且附带授权声明。本清单只做原样分发。

export interface OpenSourceFont {
    /** 市场内部 ID。 */
    id: string;
    name: string;
    alias: string;
    designer: string;
    license: string;
    /** 来源分组，与筛选胶囊的 src:* 对应。 */
    source: 'google' | 'zcool' | 'lxgw' | 'latin';
    /** 风格标记，与筛选胶囊的 slug 对应。 */
    styles: string[];
    /** 直链（jsDelivr，带 CORS）。 */
    url: string;
    fileName: string;
    /** 卡片上的一行说明。 */
    note: string;
}

const GF = 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/';

export const OPEN_SOURCE_FONTS: readonly OpenSourceFont[] = Object.freeze([
    {
        id: 'oss-mashanzheng', name: '马善政毛笔楷书', alias: 'Ma Shan Zheng',
        designer: '马善政 / Google Fonts', license: 'OFL 1.1', source: 'google',
        styles: ['kai', 'mao'], url: GF + 'mashanzheng/MaShanZheng-Regular.ttf',
        fileName: 'MaShanZheng-Regular.ttf', note: '毛笔楷书 · 单字重 TTF',
    },
    {
        id: 'oss-zcoolxiaowei', name: '站酷小薇体', alias: 'ZCOOL XiaoWei',
        designer: '站酷 / Google Fonts', license: 'OFL 1.1', source: 'zcool',
        styles: ['serif'], url: GF + 'zcoolxiaowei/ZCOOLXiaoWei-Regular.ttf',
        fileName: 'ZCOOLXiaoWei-Regular.ttf', note: '宋体骨架 · 单字重 TTF',
    },
    {
        id: 'oss-zcoolqingke', name: '站酷庆科黄油体', alias: 'ZCOOL QingKe HuangYou',
        designer: '站酷 / Google Fonts', license: 'OFL 1.1', source: 'zcool',
        styles: ['sans', 'display'], url: GF + 'zcoolqingkehuangyou/ZCOOLQingKeHuangYou-Regular.ttf',
        fileName: 'ZCOOLQingKeHuangYou-Regular.ttf', note: '粗黑标题 · 单字重 TTF',
    },
    {
        id: 'oss-zcoolkuaile', name: '站酷快乐体', alias: 'ZCOOL KuaiLe',
        designer: '站酷 / Google Fonts', license: 'OFL 1.1', source: 'zcool',
        styles: ['round', 'display'], url: GF + 'zcoolkuaile/ZCOOLKuaiLe-Regular.ttf',
        fileName: 'ZCOOLKuaiLe-Regular.ttf', note: '圆润活泼 · 单字重 TTF',
    },
    {
        id: 'oss-longcang', name: '龙藏体', alias: 'Long Cang',
        designer: 'Google Fonts', license: 'OFL 1.1', source: 'google',
        styles: ['xing', 'script'], url: GF + 'longcang/LongCang-Regular.ttf',
        fileName: 'LongCang-Regular.ttf', note: '硬笔行书 · 单字重 TTF',
    },
    {
        id: 'oss-liujianmaocao', name: '刘建毛草', alias: 'Liu Jian Mao Cao',
        designer: '刘建 / Google Fonts', license: 'OFL 1.1', source: 'google',
        styles: ['cao', 'mao'], url: GF + 'liujianmaocao/LiuJianMaoCao-Regular.ttf',
        fileName: 'LiuJianMaoCao-Regular.ttf', note: '连笔草书 · 单字重 TTF',
    },
    {
        id: 'oss-zhimangxing', name: '志莽行书', alias: 'Zhi Mang Xing',
        designer: 'Google Fonts', license: 'OFL 1.1', source: 'google',
        styles: ['xing', 'script'], url: GF + 'zhimangxing/ZhiMangXing-Regular.ttf',
        fileName: 'ZhiMangXing-Regular.ttf', note: '洒脱行书 · 单字重 TTF',
    },
    {
        id: 'oss-lxgwwenkailite', name: '霞鹜文楷 Lite', alias: 'LXGW WenKai Lite',
        designer: '霞鹜字库', license: 'OFL 1.1', source: 'lxgw',
        styles: ['kai', 'serif'],
        url: 'https://cdn.jsdelivr.net/gh/lxgw/LxgwWenKai-Lite@main/fonts/TTF/LXGWWenKaiLite-Regular.ttf',
        fileName: 'LXGWWenKaiLite-Regular.ttf', note: '精简字量楷体 · 单字重 TTF',
    },
    {
        id: 'oss-jetbrainsmono', name: 'JetBrains Mono', alias: 'JetBrains Mono',
        designer: 'JetBrains', license: 'OFL 1.1', source: 'latin',
        styles: ['mono'], url: GF + 'jetbrainsmono/JetBrainsMono%5Bwght%5D.ttf',
        fileName: 'JetBrainsMono-Variable.ttf', note: '拉丁等宽 · 可变字重 TTF',
    },
    {
        id: 'oss-ibmplexmono', name: 'IBM Plex Mono', alias: 'IBM Plex Mono',
        designer: 'IBM', license: 'OFL 1.1', source: 'latin',
        styles: ['mono'], url: GF + 'ibmplexmono/IBMPlexMono-Regular.ttf',
        fileName: 'IBMPlexMono-Regular.ttf', note: '拉丁等宽 · 数百 KB',
    },
    {
        id: 'oss-dmmono', name: 'DM Mono', alias: 'DM Mono',
        designer: 'Colophon Foundry', license: 'OFL 1.1', source: 'latin',
        styles: ['mono'], url: GF + 'dmmono/DMMono-Regular.ttf',
        fileName: 'DMMono-Regular.ttf', note: '拉丁等宽 · 数百 KB',
    },
    {
        id: 'oss-spacegrotesk', name: 'Space Grotesk', alias: 'Space Grotesk',
        designer: 'Colophon Foundry', license: 'OFL 1.1', source: 'latin',
        styles: ['sans', 'display'], url: GF + 'spacegrotesk/SpaceGrotesk%5Bwght%5D.ttf',
        fileName: 'SpaceGrotesk-Variable.ttf', note: '拉丁几何无衬线 · 可变字重 TTF',
    },
]);

const BY_ID = new Map(OPEN_SOURCE_FONTS.map(font => [font.id, font]));
export const findOpenSourceFont = (id: string): OpenSourceFont | undefined => BY_ID.get(id);

/** 一页几条：清单不大，两页就能看完。 */
export const OPEN_SOURCE_PAGE_SIZE = 12;

/**
 * 本地检索 + 分页。category 是筛选胶囊的 slug：
 *   all / zh / 未知（包括旧版本存下来的 zh/tag-xxx）→ 不过滤
 *   src:google / src:zcool / src:lxgw / src:latin → 按来源
 *   其余 → 按 styles 里是否包含
 */
export const searchOpenSourceFonts = (category: string, keyword: string, page: number): {
    ids: string[]; total: number; page: number; hasMore: boolean;
} => {
    const needle = keyword.trim().toLowerCase();
    const matched = OPEN_SOURCE_FONTS.filter(font => {
        if (needle && !`${font.name}\n${font.alias}\n${font.designer}`.toLowerCase().includes(needle)) return false;
        if (!category || category === 'all' || category === 'zh' || category.startsWith('zh/')) return true;
        if (category.startsWith('src:')) return `src:${font.source}` === category;
        return font.styles.includes(category);
    });
    const start = (Math.max(1, page) - 1) * OPEN_SOURCE_PAGE_SIZE;
    return {
        ids: matched.slice(start, start + OPEN_SOURCE_PAGE_SIZE).map(font => font.id),
        total: matched.length,
        page,
        hasMore: start + OPEN_SOURCE_PAGE_SIZE < matched.length,
    };
};
