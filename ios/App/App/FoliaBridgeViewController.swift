import Capacitor

// 当前文件：在首个 Web 页面加载前注册 Folia 的 iOS 原生桥。

final class FoliaBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(FoliaIosBridgePlugin())
        bridge?.registerPluginInstance(FoliaIosPlayerPlugin())
    }
}
