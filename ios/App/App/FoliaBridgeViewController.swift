import Capacitor
import UIKit

// 当前文件：Capacitor 桥视图控制器 —— 注册 App 内 Swift 插件，并让状态栏隐藏可控。
//
// App 内插件不会出现在 capacitor.config 的 packageClassList 里（那是 npm 插件的自动
// 注册列表），必须在 capacitorDidLoad 里手动登记。

class FoliaBridgeViewController: CAPBridgeViewController {
    /// 歌词页 / 平板横屏要求收起状态栏；其余页面保持可见。
    private static var statusBarHidden = false

    override var prefersStatusBarHidden: Bool {
        FoliaBridgeViewController.statusBarHidden
    }

    override var preferredStatusBarUpdateAnimation: UIStatusBarAnimation {
        .fade
    }

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(FoliaNativePlugin())
        bridge?.registerPluginInstance(FoliaIosPlayerPlugin())
    }

    /// 由 FoliaNativePlugin 调用；下一次取值会重新问 prefersStatusBarHidden。
    static func applyStatusBarHidden(_ hidden: Bool) {
        statusBarHidden = hidden
        guard let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene,
              let root = scene.windows.first(where: { $0.isKeyWindow })?.rootViewController as? FoliaBridgeViewController
        else { return }
        root.setNeedsStatusBarAppearanceUpdate()
    }
}
