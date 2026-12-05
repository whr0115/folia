// src/utils/webViewCompat.ts
// 低版本 Android System WebView 的运行时 API 补齐层。
// 由 src/index.tsx 作为第一行的副作用 import 引入，早于任何业务模块求值。
//
// 与 index.html 的内联 ES5 兜底脚本保持同一组补齐项：内联脚本在 bundle 解析前
// 就要能独立工作（bundle 若语法失败，它仍要把原因显示出来），本文件则在 bundle
// 正常执行后再补一遍，保证两条启动路径拿到的全局对象一致。
//
// 全部用 ES5 写法：补兼容的代码自己不能先语法错误。语法层面由
// vite.config.ts 的 build.target='es2018' 负责；这里只补缺失的内建 API。
//
// 能力边界（务必如实看）：补齐能让 Chromium 80+ 正常加载；Chromium 61 以下
// 连 <script type="module"> / 动态 import 都不认，产物根本不会执行，
// 由 index.html 的启动日志屏给出可读诊断，而不是靠这里的 polyfill 救回来；
// 要让它完整运行需要另一套 ES5/IIFE 产物与 UI 降级，属于独立工程。

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
    interface Window { __foliaCompatMode?: boolean }
}

var installDone = false;

function define(obj: any, key: string, value: any): void {
    if (obj && typeof obj[key] !== 'function') {
        try {
            Object.defineProperty(obj, key, { configurable: true, writable: true, value: value });
        } catch (e) {
            obj[key] = value;
        }
    }
}

function install(): void {
    if (installDone) return;
    installDone = true;
    if (typeof window === 'undefined') return;
    var w: any = window;
    var P: any = w.Promise;
    w.__foliaCompatMode = true;

    // globalThis（Chrome 71+）
    if (typeof w.globalThis === 'undefined') {
        try { w.globalThis = w; } catch (e) { /* 只读环境忽略 */ }
    }

    // ---- Promise ----
    if (P && typeof P.allSettled !== 'function') {
        P.allSettled = function (items: any[]) {
            return P.all((items || []).map(function (item: any) {
                return P.resolve(item).then(
                    function (value: any) { return { status: 'fulfilled', value: value }; },
                    function (reason: any) { return { status: 'rejected', reason: reason }; }
                );
            }));
        };
    }
    if (P && typeof P.prototype.finally !== 'function') {
        P.prototype.finally = function (fn: any) {
            var self = this;
            return self.then(function (v: any) {
                return P.resolve(fn && fn()).then(function () { return v; });
            }, function (e: any) {
                return P.resolve(fn && fn()).then(function () { throw e; });
            });
        };
    }
    if (typeof (w as any).AggregateError !== 'function') {
        (w as any).AggregateError = function (errors: any[], message: string) {
            var err: any = new Error(message || 'All promises were rejected');
            err.name = 'AggregateError';
            err.errors = errors || [];
            return err;
        };
    }
    if (P && typeof P.any !== 'function') {
        P.any = function (items: any[]) {
            return new P(function (resolve: any, reject: any) {
                var list = [].slice.call(items || []) as any[];
                var errors: any[] = [];
                var left = list.length;
                var i: number;
                if (!left) { reject(new (w as any).AggregateError([], 'All promises were rejected')); return; }
                for (i = 0; i < list.length; i++) {
                    (function (idx: number) {
                        P.resolve(list[idx]).then(resolve, function (e: any) {
                            errors[idx] = e; left -= 1;
                            if (!left) reject(new (w as any).AggregateError(errors, 'All promises were rejected'));
                        });
                    })(i);
                }
            });
        };
    }

    // ---- AbortController / AbortSignal（Chrome 66+；60 级整体缺失）----
    if (typeof (w as any).AbortController !== 'function') {
        var FoliaAbortSignal: any = function (this: any) {
            this.aborted = false; this.reason = undefined; this._listeners = []; this.onabort = null;
        };
        FoliaAbortSignal.prototype.addEventListener = function (type: string, fn: any) {
            if (type === 'abort' && typeof fn === 'function') this._listeners.push(fn);
        };
        FoliaAbortSignal.prototype.removeEventListener = function (_type: string, fn: any) {
            var i = this._listeners.indexOf(fn);
            if (i >= 0) this._listeners.splice(i, 1);
        };
        FoliaAbortSignal.prototype.dispatchEvent = function () { return true; };
        FoliaAbortSignal.prototype.throwIfAborted = function () { if (this.aborted) throw this.reason; };
        (w as any).AbortSignal = FoliaAbortSignal;
        (w as any).AbortController = function (this: any) {
            var signal = new FoliaAbortSignal();
            this.signal = signal;
            this.abort = function (reason: any) {
                if (signal.aborted) return;
                signal.aborted = true; signal.reason = reason;
                var list = signal._listeners.slice(), i: number;
                for (i = 0; i < list.length; i++) {
                    try { list[i].call(signal, { type: 'abort', target: signal }); } catch (e) { /* noop */ }
                }
                if (typeof signal.onabort === 'function') {
                    try { signal.onabort({ type: 'abort', target: signal }); } catch (e) { /* noop */ }
                }
            };
        };
    }
    if ((w as any).AbortSignal && typeof (w as any).AbortSignal.timeout !== 'function') {
        (w as any).AbortSignal.timeout = function (ms: number) {
            var controller = new (w as any).AbortController();
            w.setTimeout(function () { controller.abort(); }, ms);
            return controller.signal;
        };
    }

    // ---- Array / String / Object ----
    define(Array.prototype, 'at', function (this: any, index: number) {
        var n = Math.trunc(index) || 0, len = this.length;
        if (n < 0) n += len;
        return (n < 0 || n >= len) ? undefined : this[n];
    });
    define(Array.prototype, 'includes', function (this: any, item: any) {
        var i: number, n = this.length;
        for (i = 0; i < n; i++) {
            if (this[i] === item || (this[i] !== this[i] && item !== item)) return true;
        }
        return false;
    });
    define(Array.prototype, 'flat', function (this: any, depth: any) {
        var d = depth === undefined ? 1 : Number(depth) || 0, out: any[] = [], i: number, j: number, v: any;
        for (i = 0; i < this.length; i++) {
            v = this[i];
            if (d > 0 && Object.prototype.toString.call(v) === '[object Array]') {
                var sub = v.flat(d - 1);
                for (j = 0; j < sub.length; j++) out.push(sub[j]);
            } else out.push(v);
        }
        return out;
    });
    define(Array.prototype, 'flatMap', function (this: any, fn: any, thisArg: any) {
        return this.map(fn, thisArg).flat(1);
    });
    define(String.prototype, 'replaceAll', function (this: any, search: any, replacement: any) {
        var s = String(this);
        if (search instanceof RegExp) return s.replace(search, replacement);
        return s.split(String(search)).join(String(replacement));
    });
    define(String.prototype, 'padStart', function (this: any, n: any, fill: any) {
        var s = String(this), len = Number(n) || 0, pad = fill === undefined ? ' ' : String(fill), out = '';
        if (len <= s.length || pad === '') return s;
        while (out.length < len - s.length) out += pad;
        return out.slice(0, len - s.length) + s;
    });
    define(String.prototype, 'padEnd', function (this: any, n: any, fill: any) {
        var s = String(this), len = Number(n) || 0, pad = fill === undefined ? ' ' : String(fill), out = '';
        if (len <= s.length || pad === '') return s;
        while (out.length < len - s.length) out += pad;
        return s + out.slice(0, len - s.length);
    });
    define(String.prototype, 'trimStart', function (this: any) { return String(this).replace(/^\s+/, ''); });
    define(String.prototype, 'trimEnd', function (this: any) { return String(this).replace(/\s+$/, ''); });
    define(Object, 'hasOwn', function (obj: any, key: any) {
        return Object.prototype.hasOwnProperty.call(obj, key);
    });
    define(Object, 'fromEntries', function (pairs: any) {
        var out: any = {}, arr = Array.from ? Array.from(pairs) : [].slice.call(pairs);
        arr.forEach(function (pair: any) { out[pair[0]] = pair[1]; });
        return out;
    });
    define(Object, 'entries', function (o: any) {
        var out: any[] = [], k: string;
        for (k in o) { if (Object.prototype.hasOwnProperty.call(o, k)) out.push([k, o[k]]); }
        return out;
    });
    define(Object, 'values', function (o: any) {
        var out: any[] = [], k: string;
        for (k in o) { if (Object.prototype.hasOwnProperty.call(o, k)) out.push(o[k]); }
        return out;
    });

    // ---- 其它全局 ----
    if (typeof (w as any).structuredClone !== 'function') {
        (w as any).structuredClone = function (value: any) {
            if (value === undefined || typeof value === 'function') return value;
            try { return JSON.parse(JSON.stringify(value)); } catch (e) { return value; }
        };
    }
    if (typeof (w as any).queueMicrotask !== 'function') {
        (w as any).queueMicrotask = function (fn: any) { P.resolve().then(fn); };
    }
    if (typeof (w as any).requestIdleCallback !== 'function') {
        (w as any).requestIdleCallback = function (fn: any) {
            var start = Date.now();
            return w.setTimeout(function () {
                fn({ didTimeout: true, timeRemaining: function () { return Math.max(0, 50 - (Date.now() - start)); } });
            }, 1);
        };
        (w as any).cancelIdleCallback = function (id: any) { w.clearTimeout(id); };
    }
    if (typeof (w as any).Symbol !== 'undefined' && typeof (w as any).Symbol.asyncIterator === 'undefined') {
        try { (w as any).Symbol.asyncIterator = (w as any).Symbol('Symbol.asyncIterator'); } catch (e) { /* noop */ }
    }
    if ((w as any).crypto && typeof (w as any).crypto.randomUUID !== 'function') {
        (w as any).crypto.randomUUID = function () {
            var b = new Uint8Array(16), k: number, hex: string[] = [];
            var c: any = (w as any).crypto;
            if (c.getRandomValues) c.getRandomValues(b);
            else for (k = 0; k < 16; k++) b[k] = Math.floor(Math.random() * 256);
            b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
            for (k = 0; k < 16; k++) hex.push(('0' + b[k].toString(16)).slice(-2));
            return hex.slice(0, 4).join('') + '-' + hex.slice(4, 6).join('') + '-' +
                   hex.slice(6, 8).join('') + '-' + hex.slice(8, 10).join('') + '-' +
                   hex.slice(10, 16).join('');
        };
    }
    if ((w as any).NodeList && typeof (w as any).NodeList.prototype.forEach !== 'function') {
        (w as any).NodeList.prototype.forEach = Array.prototype.forEach;
    }
    if ((w as any).CSS && typeof (w as any).CSS.escape !== 'function') {
        (w as any).CSS.escape = function (s: any) { return String(s).replace(/([^\w-])/g, '\\$1'); };
    }
    if (typeof (w as any).CustomEvent !== 'function') {
        (w as any).CustomEvent = function (type: string, params: any) {
            params = params || {};
            var e: any = document.createEvent('CustomEvent');
            e.initCustomEvent(type, !!params.bubbles, !!params.cancelable, params.detail);
            return e;
        };
    }
    // Intl.Segmenter 降级：按码点切分，保证歌词切分不抛异常。
    var IntlAny: any = typeof Intl !== 'undefined' ? (Intl as any) : undefined;
    if (IntlAny && typeof IntlAny.Segmenter !== 'function') {
        IntlAny.Segmenter = function (this: any, _locale: any, options: any) {
            this.segment = function (input: string) {
                var chars = Array.from ? Array.from(String(input)) : String(input).split('');
                var i = 0;
                var it = typeof (w as any).Symbol !== 'undefined' && (w as any).Symbol.iterator
                    ? (w as any).Symbol.iterator : '@@iterator';
                var result: any = {};
                result[it] = function () {
                    return {
                        next: function () {
                            if (i >= chars.length) return { done: true, value: undefined };
                            var segment = chars[i]; i += 1;
                            return { done: false, value: {
                                segment: segment, index: i - 1,
                                isWordLike: options && options.granularity === 'word' ? /\w/.test(segment) : undefined
                            } };
                        }
                    };
                };
                return result;
            };
        };
    }
    if (IntlAny) {
        var names = ['PluralRules', 'RelativeTimeFormat', 'ListFormat'], ni: number;
        for (ni = 0; ni < names.length; ni++) {
            (function (name: string) {
                if (typeof IntlAny[name] !== 'function') {
                    IntlAny[name] = function (this: any) {
                        this.select = function () { return 'other'; };
                        this.format = function (v: any) { return String(v); };
                        this.formatToParts = function (v: any) { return [{ type: 'literal', value: String(v) }]; };
                        this.resolvedOptions = function () { return { locale: 'zh-CN' }; };
                    };
                }
            })(names[ni]);
        }
    }
    // ResizeObserver / IntersectionObserver 的最小兜底：缺失时不抛，交给调用方降级。
    if (typeof (w as any).ResizeObserver !== 'function') {
        (w as any).ResizeObserver = function (this: any, cb: any) {
            this.observe = function () {}; this.unobserve = function () {}; this.disconnect = function () {};
            this._cb = cb;
        };
    }
    if (typeof (w as any).IntersectionObserver !== 'function') {
        (w as any).IntersectionObserver = function (this: any, cb: any) {
            this.observe = function (el: any) {
                if (cb) cb([{ target: el, isIntersecting: true, intersectionRatio: 1 }], this);
            };
            this.unobserve = function () {}; this.disconnect = function () {};
        };
    }
}

install();
export default install;
