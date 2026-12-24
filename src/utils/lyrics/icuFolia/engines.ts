import type { IcuFoliaEngines } from './segmenter';

// src/utils/lyrics/icuFolia/engines.ts
// lite-extreme：移除了 jieba 词典与 HMM 表（约 4.4MB 的虚拟模块），中文分词退回 ICU
// 自带的 CJK 词典（Intl.Segmenter）；日文仍用 BudouX（体积很小）。接口不变，
// 调用方（segmenter.ts / index.ts）无感知。

const chineseSegmenter = new Intl.Segmenter('zh', { granularity: 'word' });

export const loadIcuFoliaEngines = async (): Promise<IcuFoliaEngines> => {
    const { createJapaneseParser } = await import('./budouxJapanese');
    const japanese = createJapaneseParser();

    return {
        cutChinese(text) {
            return Array.from(chineseSegmenter.segment(text), part => part.segment);
        },
        parseJapanese: text => japanese.parse(text),
    };
};
