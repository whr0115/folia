// src/services/fontMarket/fontsNetCnFont.ts
//
// 把市场里选中的开源字体变成「用户上传的字体」。
//
// 以前这条路是：原生下载 zip → 解压 → 读成 base64 过桥 → File。商业字库会在
// 下载接口回「需购买 / 需授权」，能下的整包又常大到过桥被截断。现在清单里
// 全是 OFL 直链 TTF，直接在 WebView 里 fetch 成 File 即可，不再碰原生桥。
//
// 注册、落盘、通知以及所有生效点仍然复用 handleUploadLyricsCustomFont，
// 不另开一条 FontFace 路径 —— 否则会出现「这里变了那里没变」。

import { findOpenSourceFont } from './openSourceFonts';
import { describeFontsCnError } from './fontsNetCn';
import { useTypographySettingsStore } from '../../stores/useTypographySettingsStore';

export interface InstallMarketFontResult {
    ok: boolean;
    /** 字体家族名（供界面显示，实际生效由 store 决定）。 */
    family: string | null;
    error: string | null;
    fileName: string;
    /** 读出来的字体文件，交给调用方推给原生（桌面 / 状态栏歌词）。 */
    file: File | null;
}

/** 单字体上限：超过这个数多半是拿错了文件，别让 WebView 扛着。 */
const MAX_FONT_BYTES = 24 * 1024 * 1024;

export interface InstallMarketFontOptions {
    /** 是否把它设成 App 内歌词字体。默认 false：只给原生悬浮窗用。 */
    applyToApp?: boolean;
    /** 下载进度 0..1，用来顶掉以前原生 zip 下载那套进度事件。 */
    onProgress?: (progress: number) => void;
}

const failure = (code: string): InstallMarketFontResult => ({
    ok: false,
    family: null,
    error: describeFontsCnError(code),
    fileName: '',
    file: null,
});

/**
 * 下载并安装一款开源字体。
 *
 * @param fontId 清单里的 id（oss-xxx）
 * @param label  展示名，会成为上传后的字体标签
 */
export const installFontsCnFont = async (
    fontId: string,
    label?: string,
    options?: InstallMarketFontOptions,
): Promise<InstallMarketFontResult> => {
    const font = findOpenSourceFont(fontId);
    if (!font) return failure('FontNotFound');

    const applyToApp = options?.applyToApp === true;
    const onProgress = options?.onProgress;
    let file: File;
    try {
        onProgress?.(0.08);
        const response = await fetch(font.url, {
            method: 'GET',
            headers: { Accept: 'font/ttf,font/woff2,application/octet-stream;q=0.9,*/*;q=0.1' },
        });
        if (!response.ok) return failure('HttpError');
        const blob = await response.blob();
        onProgress?.(0.72);
        if (!blob.size || blob.size > MAX_FONT_BYTES) return failure('InvalidFont');
        // 文件名带展示名，上传后的标签就是字体本名而不是一串 id。
        const extension = font.fileName.slice(font.fileName.lastIndexOf('.')) || '.ttf';
        file = new File([blob], `${label || font.name}${extension}`, { type: 'font/ttf' });
    } catch {
        return failure('NetworkError');
    }

    onProgress?.(0.86);

    if (!applyToApp) {
        /*
         * 只给桌面 / 状态栏歌词用：不碰 App 内歌词字体。
         * 文件照常带出去，由 applyFontTargets 推给原生。
         */
        return {
            ok: true,
            family: label ?? font.name,
            error: null,
            fileName: font.fileName,
            file,
        };
    }

    try {
        const result = await useTypographySettingsStore.getState().handleUploadLyricsCustomFont(file);
        if (!result.ok) return failure(result.error ?? 'InvalidFont');
        const family = useTypographySettingsStore.getState().lyricsCustomFont?.family ?? null;
        onProgress?.(0.96);
        return { ok: true, family, error: null, fileName: font.fileName, file };
    } catch (error) {
        return {
            ...failure('InvalidFont'),
            error: (error as Error)?.message ?? describeFontsCnError('InvalidFont'),
        };
    }
};
