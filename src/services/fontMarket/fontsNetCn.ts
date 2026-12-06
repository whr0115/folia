// src/services/fontMarket/fontsNetCn.ts
//
// 字体市场的旧目录层（第三方站点）。已停用，字体市场改走内置开源清单；本文件未被引用。
//
// 原因：那里的目录混着大量商业字库，下载接口会回「需购买 / 需授权」，
// 能下的又常是十几 MB 的整包 zip；列表还得解析第三方 HTML，站点一改版就空。
// 现在整层换成本地开源清单（见 openSourceFonts.ts）：只列 OFL 字体、
// 直链下载、本地检索与分页，不依赖任何外部页面结构。
//
// 保留本文件的导出名与类型，是为了让上层 UI 一行都不用改。

import { findOpenSourceFont, searchOpenSourceFonts } from './openSourceFonts';

const PREVIEWER = 'https://localhost/'; // 原预览服务已停用，该目录层未被引用

/**
 * 分类胶囊：前两组是「全部 / 中文」，中间按风格，最后按来源。
 *
 * `preview` 是该组默认的预览样文：拉丁小包用英文样文，否则中文样文在纯拉丁
 * 字体里会渲染成一片空白。`src:*` 只是筛来源，不牵涉授权 —— 清单里全是 OFL。
 */
export interface FontsCnCategory {
    slug: string;
    label: string;
    /** 预览样文；不给就用组默认。 */
    preview?: string;
    /** 分组，界面上分两排显示。 */
    group: 'type' | 'style' | 'foundry';
}

export const FONTS_CN_CATEGORIES: FontsCnCategory[] = [
    { slug: 'all', label: '全部', group: 'type', preview: '永风起时花落无声 AaBb 123' },
    { slug: 'zh', label: '中文', group: 'type', preview: '永风起时花落无声' },
    // —— 风格 ——
    { slug: 'sans', label: '无衬线', group: 'style', preview: '永风起时花落无声 AaBb' },
    { slug: 'serif', label: '衬线', group: 'style', preview: '永风起时花落无声' },
    { slug: 'kai', label: '楷书', group: 'style', preview: '永风起时花落无声' },
    { slug: 'xing', label: '行书', group: 'style', preview: '永风起时花落无声' },
    { slug: 'cao', label: '草书', group: 'style', preview: '永风起时花落无声' },
    { slug: 'mao', label: '毛笔', group: 'style', preview: '永风起时花落无声' },
    { slug: 'round', label: '圆体', group: 'style', preview: '永风起时花落无声' },
    { slug: 'display', label: '展示', group: 'style', preview: '永风起时花落无声' },
    { slug: 'mono', label: '等宽', group: 'style', preview: 'Folia 0123 AaBb' },
    // —— 来源 / 授权（全是 OFL，点开只是筛来源） ——
    { slug: 'src:google', label: 'Google Fonts', group: 'foundry', preview: '永风起时花落无声' },
    { slug: 'src:zcool', label: '站酷', group: 'foundry', preview: '永风起时花落无声' },
    { slug: 'src:lxgw', label: '霞鹜字库', group: 'foundry', preview: '永风起时花落无声' },
    { slug: 'src:latin', label: '拉丁小包', group: 'foundry', preview: 'The quick brown fox 0123' },
];

/** 这一组默认用什么预览文字。 */
export const categoryPreviewText = (slug: string): string => (
    FONTS_CN_CATEGORIES.find((entry) => entry.slug === slug)?.preview ?? '永风起时花落无声'
);

export interface FontsCnItem {
    /** 数字 ID，接口要的就是它。 */
    id: string;
    name: string;
    /** 列表页的静态预览图，直接可 <img src>。可能为空。 */
    coverUrl: string;
    /** 详情页路径。 */
    detailPath: string;
    /** 兼容旧字段：开源清单不再需要详情页 / 在线预览键。 */
    fontFile?: string;
    /** 直链（jsDelivr）。预览与下载都用这一份。 */
    fontUrl?: string;
    license?: string;
    designer?: string;
    note?: string;
    styles?: string[];
}

export interface FontsCnPage {
    items: FontsCnItem[];
    hasMore: boolean;
    page: number;
}

/** 把一条开源字体记录摊成 UI 要的卡片形状。 */
const toItem = (id: string): FontsCnItem | null => {
    const font = findOpenSourceFont(id);
    if (!font) return null;
    return {
        id: font.id,
        name: font.name,
        coverUrl: '',
        detailPath: '',
        fontFile: '',
        fontUrl: font.url,
        license: font.license,
        designer: font.designer,
        note: font.note,
        styles: font.styles,
    };
};

/** 本地分页：清单在包里，切分类 / 搜索都不发请求。 */
export const fetchFontsCnPage = async (
    category: string,
    page: number,
    _signal?: AbortSignal,
): Promise<FontsCnPage> => {
    const result = searchOpenSourceFonts(category, '', page);
    return {
        items: result.ids.map(toItem).filter((item): item is FontsCnItem => item !== null),
        hasMore: result.hasMore,
        page,
    };
};

/** 本地搜索：名字 / 别名 / 设计者，大小写不敏感。 */
export const searchFontsCn = async (
    keyword: string,
    page: number,
    _signal?: AbortSignal,
): Promise<FontsCnPage> => {
    if (!keyword.trim()) return { items: [], hasMore: false, page };
    const result = searchOpenSourceFonts('all', keyword, page);
    return {
        items: result.ids.map(toItem).filter((item): item is FontsCnItem => item !== null),
        hasMore: result.hasMore,
        page,
    };
};

/** 兼容旧调用：开源清单没有详情页，预览改用字体本身渲染。 */
export const fetchFontsCnDetail = async (
    _detailPath: string,
    _signal?: AbortSignal,
): Promise<{ fontFile?: string; cookie: string }> => ({ fontFile: undefined, cookie: '' });

/** 自定义文字预览图地址；拿不到 fontFile 时返回 null。 */
export const buildFontsCnPreviewUrl = (fontFile: string, text: string): string => (
    `${PREVIEWER}?font=${encodeURIComponent(fontFile)}&text=${encodeURIComponent(text)}`
);

/** 下载接口的失败码 → 面向用户的文案。 */
export const FONTS_CN_ERROR_MESSAGES: Record<string, string> = {
    // 开源直链链路自己的失败码
    FontNotFound: '清单里没有这个字体',
    NetworkError: '下载失败，请检查网络后重试（字体直链由 jsDelivr 提供）',
    HttpError: '字体源返回了错误状态，请稍后重试',
    InvalidFont: '下载到的不是可用字体文件',
};

/** 把原生返回的错误码翻译成一句人话。 */
export const describeFontsCnError = (code: string | null | undefined): string => {
    if (!code) return '';
    const head = code.split(':')[0];
    return FONTS_CN_ERROR_MESSAGES[head] ?? code;
};
