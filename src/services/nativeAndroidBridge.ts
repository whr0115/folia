// 当前文件：保留 Android 原生桥的旧导入路径；实现已平台中立在 nativeCapacitorBridge.ts。

export {
    hasNativeHttp,
    installNativeCapacitorBridge as installNativeAndroidBridge,
    isBridgedApiUrl,
    nativeHttpRequest,
} from './nativeCapacitorBridge';
export type { NativeHttpOptions } from './nativeCapacitorBridge';
