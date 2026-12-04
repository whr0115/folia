// src/utils/webViewCompat.ts
// 低版本 Android System WebView（Chromium 87~99，甚至 80~86）的 API 补齐层。
// 由 src/index.tsx 作为第一行的副作用 import 引入，早于任何业务模块求值。
//
// 全部用 ES5 写法：这个文件本身会被 esbuild 按 es2018 转译，但 polyfill 的实现
// 不能依赖任何新语法，否则「补兼容的代码自己先语法错误」就白补了。
// 语法层面（??= / ?. / 顶层 await / :has()）由 vite.config.ts 的 build.target 处理，
// 运行时缺的内建 API 由这里处理；更早的一层 ES5 兜底在 index.html 内联脚本里。

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
    interface Window { __foliaCompatMode?: boolean }
}

var installDone = false;

function install(): void {
    if (installDone) return;
    installDone = true;
    if (typeof window === 'undefined') return;
    var w: any = window;
    w.__foliaCompatMode = true;

    // Promise.allSettled（Chrome 76+，部分国产 WebView 被裁掉）
    if (typeof (Promise as any).allSettled !== 'function') {
        (Promise as any).allSettled = function (items: any[]) {
            return Promise.all((items || []).map(function (item: any) {
                return Promise.resolve(item).then(
                    function (value: any) { return { status: 'fulfilled', value: value }; },
                    function (reason: any) { return { status: 'rejected', reason: reason }; }
                );
            }));
        };
    }
    // Promise.any / AggregateError（abort 相关逻辑会用到）
    if (typeof (Promise as any).any !== 'function') {
        (Promise as any).any = function (items: any[]) {
            return new Promise(function (resolve: any, reject: any) {
                var list = items || []; var errors: any[] = []; var left = list.length;
                if (!left) { reject(new Error('All promises were rejected')); return; }
                list.forEach(function (item: any, index: number) {
                    Promise.resolve(item).then(resolve, function (e: any) {
                        errors[index] = e; left -= 1;
                        if (!left) reject(errors);
                    });
                });
            });
        };
    }
    // Array.prototype.at
    if (typeof (Array.prototype as any).at !== 'function') {
        Object.defineProperty(Array.prototype, 'at', { configurable: true, writable: true,
            value: function (index: number) {
                var n = Math.trunc(index) || 0; var len = this.length;
                if (n < 0) n += len;
                return (n < 0 || n >= len) ? undefined : this[n];
            } });
    }
    // String.prototype.replaceAll
    if (typeof (String.prototype as any).replaceAll !== 'function') {
        Object.defineProperty(String.prototype, 'replaceAll', { configurable: true, writable: true,
            value: function (search: any, replacement: any) {
                var s = String(this);
                if (search instanceof RegExp) return s.replace(search, replacement);
                return s.split(String(search)).join(String(replacement));
            } });
    }
    // Object.hasOwn / Object.fromEntries
    if (typeof (Object as any).hasOwn !== 'function') {
        (Object as any).hasOwn = function (obj: any, key: any) {
            return Object.prototype.hasOwnProperty.call(obj, key);
        };
    }
    if (typeof (Object as any).fromEntries !== 'function') {
        (Object as any).fromEntries = function (pairs: any) {
            var out: any = {};
            var arr = Array.from ? Array.from(pairs) : [].slice.call(pairs);
            arr.forEach(function (pair: any) { out[pair[0]] = pair[1]; });
            return out;
        };
    }
    // structuredClone：老 WebView 没有，退化成 JSON 深拷贝（只用于纯数据配置）
    if (typeof (w as any).structuredClone !== 'function') {
        (w as any).structuredClone = function (value: any) {
            if (value === undefined || typeof value === 'function') return value;
            try { return JSON.parse(JSON.stringify(value)); } catch (e) { return value; }
        };
    }
    // queueMicrotask
    if (typeof (w as any).queueMicrotask !== 'function') {
        (w as any).queueMicrotask = function (fn: any) { Promise.resolve().then(fn); };
    }
    // requestIdleCallback：低端机上用 setTimeout 退化，避免整条预暖链不执行
    if (typeof (w as any).requestIdleCallback !== 'function') {
        (w as any).requestIdleCallback = function (fn: any) {
            var start = Date.now();
            return w.setTimeout(function () {
                fn({ didTimeout: true, timeRemaining: function () { return Math.max(0, 50 - (Date.now() - start)); } });
            }, 1);
        };
        (w as any).cancelIdleCallback = function (id: any) { w.clearTimeout(id); };
    }
    // AbortSignal.timeout / AbortController.timeout（Chromium 103 才有）
    if (typeof (w as any).AbortSignal !== 'undefined' && typeof (w as any).AbortSignal.timeout !== 'function') {
        (w as any).AbortSignal.timeout = function (ms: number) {
            var controller = new (w as any).AbortController();
            w.setTimeout(function () { controller.abort(); }, ms);
            return controller.signal;
        };
    }
    // Intl.Segmenter：87 以下没有。退化成按码点切分（歌词按字素切分的兜底，
    // 中文/英文基本等价；组合 emoji 会拆开，但不会白屏）。
    var IntlAny: any = typeof Intl !== 'undefined' ? (Intl as any) : undefined;
    if (IntlAny && typeof IntlAny.Segmenter !== 'function') {
        IntlAny.Segmenter = function (this: any, _locale: any, options: any) {
            this.segment = function (input: string) {
                var chars = Array.from ? Array.from(String(input)) : String(input).split('');
                var i = 0;
                return {
                    [typeof Symbol !== 'undefined' && Symbol.iterator ? Symbol.iterator : '@@iterator']: function () {
                        return {
                            next: function () {
                                if (i >= chars.length) return { done: true, value: undefined };
                                var segment = chars[i]; i += 1;
                                return { done: false, value: { segment: segment, index: i - 1,
                                    isWordLike: options && options.granularity === 'word' ? /\w/.test(segment) : undefined } };
                            }
                        };
                    }
                };
            };
        };
    }
    // ResizeObserver / IntersectionObserver 的最小兜底：缺失时不要抛，交给调用方降级。
    if (typeof (w as any).ResizeObserver !== 'function') {
        (w as any).ResizeObserver = function (this: any, cb: any) {
            this.observe = function () {}; this.unobserve = function () {}; this.disconnect = function () {};
            this._cb = cb;
        };
    }
    if (typeof (w as any).IntersectionObserver !== 'function') {
        (w as any).IntersectionObserver = function (this: any, cb: any) {
            this.observe = function (el: any) { if (cb) cb([{ target: el, isIntersecting: true, intersectionRatio: 1 }], this); };
            this.unobserve = function () {}; this.disconnect = function () {};
        };
    }
}

install();
export default install;
