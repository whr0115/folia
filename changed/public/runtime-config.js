// 当前文件：非 Docker Web 部署的空运行时配置，具体值继续由 Vite 环境变量提供。
window.__FOLIA_RUNTIME_CONFIG__ = window.__FOLIA_RUNTIME_CONFIG__ || {};

// 低端 Android 的默认渲染档位兜底（P1）。源码侧的 installRenderPixelRatioLimit /
// resolveInitialVisualizerFrameRate 已经改过默认值；这里只在「从来没存过」时补写一次，
// 覆盖旧版本残留的「跟随屏幕 / 60fps」也不会动用户手动选过的任何档位。
// 全部 ES5 写法：这个文件在 index.html 里是同步脚本，比 module bundle 更早执行，
// 老 WebView 必须能直接解析，不能用可选链 / ?? / 箭头函数。
(function () {
  try {
    var ua = navigator.userAgent || '';
    if (!/Android/i.test(ua)) return;
    var ls = window.localStorage;
    if (ls.getItem('render_pixel_ratio') === null) ls.setItem('render_pixel_ratio', '1');
    if (ls.getItem('visualizer_frame_rate') === null) ls.setItem('visualizer_frame_rate', '30');
  } catch (e) {
    // 存储不可用时静默跳过，交由源码侧默认值接管，不影响启动。
  }
})();
