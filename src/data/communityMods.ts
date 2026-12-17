// src/data/communityMods.ts
// 上游 QQ 交流群自制模组：清单与 zip 都放在 whr0115/folia-mod 仓库，运行时联网检索。
// 不随 APK 打包——群里作者加模组只需往仓库加一条 catalog.json 记录 + 一个 zip，
// App 下次进模组市场就能检索到，不必重新出包。
//
// 先取 raw.githubusercontent.com（最新），失败回退 jsDelivr CDN（国内更快、抗抖动）。

import type { FoliumCatalogEntry } from './foliumCatalog';
import { officialDownloadUrl, type OfficialDownload } from './officialDownloads';

const RAW_BASE = 'https://raw.githubusercontent.com/whr0115/folia-mod/main';
const CDN_BASE = 'https://cdn.jsdelivr.net/gh/whr0115/folia-mod@main';

export const COMMUNITY_CATALOG_SOURCE = 'whr0115/folia-mod · main';
/** 社区模组所在的仓库页——详情页「源码仓库」按钮指这里，而不是 zip 直链（点开就下载是不对的）。 */
const COMMUNITY_REPO_URL = 'https://github.com/whr0115/folia-mod';

/**
 * 单个 fetch 的超时上限。raw 卡住时不能让「安装中…」一直转——超时后自动切备源。
 * 用 AbortController + setTimeout 手动实现，不依赖较新的 AbortSignal.timeout（低版本 WebView 可能没有）。
 */
const FETCH_TIMEOUT_MS = 20000;

/** 可安装 zip 的硬上限（字节）。超过直接拒绝，避免 base64 过桥时内存翻几倍导致低配机 OOM。 */
const MAX_ZIP_BYTES = 30 * 1024 * 1024; // 30 MB

/** 逐源尝试 fetch，任一成功即返回；单源超时/失败自动切下一个；全失败抛最后一个错误。 */
const fetchFirst = async (urls: string[], init?: RequestInit, timeoutMs = FETCH_TIMEOUT_MS): Promise<Response> => {
    let lastError: unknown;
    for (const url of urls) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const response = await fetch(url, { ...init, signal: controller.signal });
            clearTimeout(timer);
            if (response.ok) return response;
            lastError = new Error(`HTTP ${response.status} @ ${url}`);
        } catch (error) {
            clearTimeout(timer);
            lastError = error instanceof Error && error.name === 'AbortError'
                ? new Error(`timeout @ ${url}`)
                : error;
        }
    }
    throw lastError instanceof Error ? lastError : new Error('fetch-failed');
};

interface CommunityModRecord {
    id: string;
    name: string;
    author: string;
    version: string;
    description: string;
    category: string;
    tags?: string[];
    signed?: boolean;
    sizeKb?: number | null;
    zip: string;
    updatedAt?: string | null;
}

/** 把仓库里的文件名解析成可下载的直链（带 raw → CDN 备源，安装时逐个尝试）。 */
export const communityZipUrls = (zip: string): string[] => {
    const safe = encodeURIComponent(zip);
    return [`${RAW_BASE}/${safe}`, `${CDN_BASE}/${safe}`];
};

/**
 * 拉取 folia-mod 仓库的 catalog.json，映射成市场条目。
 * 联网失败时返回空数组——市场里的内置清单照常可用，只是这一来源暂时为空。
 */
export const fetchCommunityCatalog = async (): Promise<FoliumCatalogEntry[]> => {
    try {
        const response = await fetchFirst([`${RAW_BASE}/catalog.json`, `${CDN_BASE}/catalog.json`], { cache: 'no-store' });
        const data: unknown = await response.json();
        const mods = (data as { mods?: CommunityModRecord[] })?.mods;
        if (!Array.isArray(mods)) return [];
        return mods.filter(mod => mod && typeof mod.id === 'string' && typeof mod.zip === 'string').map(mod => ({
            id: `group-${mod.id}`,
            name: String(mod.name ?? mod.id),
            author: String(mod.author ?? ''),
            version: String(mod.version ?? ''),
            description: String(mod.description ?? ''),
            origin: 'qqgroup',
            category: String(mod.category ?? '其他'),
            tags: Array.isArray(mod.tags) ? mod.tags.map(String) : [],
            signed: Boolean(mod.signed),
            sizeKb: typeof mod.sizeKb === 'number' ? mod.sizeKb : null,
            path: null,
            // 「源码仓库」按钮应指向仓库本身，不是 zip 直链；zip 走 downloadUrl 单独安装。
            sourceUrl: COMMUNITY_REPO_URL,
            updatedAt: mod.updatedAt ? String(mod.updatedAt) : null,
            digest: null,
            downloadUrl: mod.zip,
        }));
    } catch {
        return [];
    }
};

/**
 * 把 zip 字节转成 base64 前先做体积防护：
 *  - 超过 MAX_ZIP_BYTES 直接拒绝（base64 过桥峰值约 1.33x，再叠加桥接拷贝，低配机易 OOM）；
 *  - catalog 标了 sizeKb 时按 ±10% 容差比对，明显不符视为源被篡改/下错文件。
 */
const zipBytesToBase64 = async (bytes: Uint8Array, expectedSizeKb?: number | null): Promise<string> => {
    if (!bytes.byteLength) throw new Error('zip-empty');
    if (bytes.byteLength > MAX_ZIP_BYTES) {
        throw new Error(`zip-too-large: ${(bytes.byteLength / 1024 / 1024).toFixed(1)}MB > 30MB`);
    }
    if (typeof expectedSizeKb === 'number' && expectedSizeKb > 0) {
        const actualKb = bytes.byteLength / 1024;
        if (Math.abs(actualKb - expectedSizeKb) / expectedSizeKb > 0.1) {
            throw new Error(`zip-size-mismatch: ${actualKb.toFixed(1)}KB != ${expectedSizeKb}KB`);
        }
    }
    // 明确裁出 ArrayBuffer（不是 ArrayBufferLike）：TS 5.7 下 BlobPart 只收真 ArrayBuffer。
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    return await blobToBase64(new Blob([buffer], { type: 'application/zip' }));
};

/**
 * 社区 zip → base64；raw 失败自动回退 CDN，单源超时切换。
 * 体积/尺寸防护交给 zipBytesToBase64（社区 catalog 的 sizeKb 是 KB）。
 */
export const fetchCommunityZipBase64 = async (zip: string, expectedSizeKb?: number | null): Promise<string> => {
    const response = await fetchFirst(communityZipUrls(zip));
    const bytes = new Uint8Array(await response.arrayBuffer());
    return await zipBytesToBase64(bytes, expectedSizeKb);
};

/** Blob -> base64（去掉 data URL 前缀）。 */
const blobToBase64 = (blob: Blob): Promise<string> => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('read-failed'));
    reader.onload = () => {
        const text = typeof reader.result === 'string' ? reader.result : '';
        resolve(text.slice(text.indexOf(',') + 1));
    };
    reader.readAsDataURL(blob);
});

/** 计算字节的 SHA-256（小写十六进制）；WebCrypto 不可用时返回 null。 */
const sha256Hex = async (bytes: ArrayBuffer): Promise<string | null> => {
    try {
        if (!globalThis.crypto?.subtle) return null;
        const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
        return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
    } catch {
        return null;
    }
};

/**
 * 从 folium-compound 官方站下载官方模组的 zip，核对 SHA-256 后转成 base64。
 * 哈希对不上直接拒绝（防止源站被篡改），WebCrypto 不可用时退化为不校验但不阻断下载。
 */
export const fetchOfficialZipBase64 = async (download: OfficialDownload): Promise<string> => {
    const response = await fetchFirst([officialDownloadUrl(download.fileName)], {
        cache: 'no-store',
        headers: { accept: 'application/zip,application/octet-stream' },
    });
    const bytes = new Uint8Array(await response.arrayBuffer());
    const actual = await sha256Hex(bytes.buffer);
    if (actual && actual !== download.sha256.toLowerCase()) {
        throw new Error('download-checksum-mismatch');
    }
    // download.size 是字节，转成 KB 传给统一的体积/尺寸防护；SHA-256 已校验过来源。
    const expectedKb = download.size > 0 ? download.size / 1024 : null;
    return await zipBytesToBase64(bytes, expectedKb);
};
