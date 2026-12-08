import AVFoundation
import Capacitor
import UIKit

// 当前文件：FoliaNativePlayer 的 iOS 实现（AVPlayer）。
//
// 与 `src/services/playbackEngine/nativePlayerPlugin.ts` 一一对应：方法名、事件名
// （`foliaNativePlayer` / `foliaIosRemote`）、字段名改一处两边都要改。
//
// 只实现基础传输能力。Android 专属的均衡器 / 频谱 / 人声分离 / 链路诊断在这里
// **没有**对应方法：Web 侧用 nativePlayerCapabilities 判断平台，不会调用它们。

/// 「与其他音源同时播放」：Web 的设置推过来之后两个插件共享同一个值。
final class FoliaAudioSessionSettings {
    static var mixWithOthers = false
}

@objc(FoliaIosPlayerPlugin)
public class FoliaIosPlayerPlugin: CAPPlugin, CAPBridgedPlugin {    public let identifier = "FoliaIosPlayerPlugin"
    public let jsName = "FoliaNativePlayer"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "prepare", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "play", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pause", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "seek", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setVolume", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSpeed", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setRepeatMode", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getSnapshot", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "release", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "updateNowPlaying", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearNowPlaying", returnType: CAPPluginReturnPromise),
    ]

    private let coordinator = FoliaIosPlayerCoordinator()
    private var interruptionObserver: NSObjectProtocol?

    override public func load() {
        // 只配置类别，不激活会话：App 一启动就抢走音频会把用户正在听的其他 App 停掉。
        FoliaAudioSessionSettings.configureCategory()
        coordinator.onEvent = { [weak self] payload in
            guard let self else { return }
            // 字典在生成时已经固化；这里只负责切到主线程派发。
            DispatchQueue.main.async {
                self.notifyListeners("foliaNativePlayer", data: payload)
            }
        }
        FoliaNowPlayingController.shared.activate(coordinator: coordinator) { [weak self] command in
            self?.notifyListeners("foliaIosRemote", data: ["command": command])
        }
        interruptionObserver = NotificationCenter.default.addObserver(
            forName: AVAudioSession.interruptionNotification,
            object: nil,
            queue: .main
        ) { [weak self] note in
            guard
                let self,
                let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
                let type = AVAudioSession.InterruptionType(rawValue: raw)
            else { return }
            if type == .began {
                // 电话 / 闹钟 / 其他 App 抢走音频：停下并让界面跟上（事件会到 Web）。
                self.coordinator.pause()
            } else {
                // 系统不会替用户自动恢复播放：只有用户再按播放时才重新激活会话。
                FoliaAudioSessionSettings.configureCategory()
            }
        }
    }

    deinit {
        if let interruptionObserver {
            NotificationCenter.default.removeObserver(interruptionObserver)
        }
    }

    // MARK: - 传输

    @objc func prepare(_ call: CAPPluginCall) {
        guard let url = call.getString("url"), !url.isEmpty else {
            call.reject("url is required")
            return
        }
        let startPosition = call.getInt("startPositionMs").map(Int64.init)
        let started = coordinator.prepare(
            url: url,
            startPositionMs: startPosition,
            repeatMode: call.getInt("repeatMode"),
            songKey: call.getString("songKey"),
            sourceToken: call.getString("sourceToken")
        )
        if started {
            call.resolve(["ok": true])
        } else {
            call.reject("invalid url")
        }
    }

    @objc func play(_ call: CAPPluginCall) {
        coordinator.play()
        call.resolve(["ok": true])
    }

    @objc func pause(_ call: CAPPluginCall) {
        coordinator.pause()
        call.resolve(["ok": true])
    }

    @objc func stop(_ call: CAPPluginCall) {
        coordinator.stop()
        call.resolve(["ok": true])
    }

    @objc func seek(_ call: CAPPluginCall) {
        guard let positionMs = call.getInt("positionMs") else {
            call.reject("positionMs is required")
            return
        }
        coordinator.seek(toMs: Int64(max(0, positionMs))) { _ in
            call.resolve(["ok": true])
        }
    }

    @objc func setVolume(_ call: CAPPluginCall) {
        coordinator.setVolume(Float(call.getDouble("volume") ?? 1))
        call.resolve()
    }

    @objc func setSpeed(_ call: CAPPluginCall) {
        coordinator.setSpeed(Float(call.getDouble("speed") ?? 1))
        call.resolve()
    }

    @objc func setRepeatMode(_ call: CAPPluginCall) {
        coordinator.setRepeatMode(call.getInt("repeatMode") ?? 0)
        call.resolve()
    }

    @objc func getSnapshot(_ call: CAPPluginCall) {
        call.resolve(coordinator.snapshot())
    }

    @objc func release(_ call: CAPPluginCall) {
        coordinator.releasePlayer()
        call.resolve()
    }

    // MARK: - 锁屏信息

    @objc func updateNowPlaying(_ call: CAPPluginCall) {
        FoliaNowPlayingController.shared.updateMetadata(
            title: call.getString("title") ?? "",
            artist: call.getString("artist") ?? "",
            album: call.getString("album") ?? "",
            artworkUrl: call.getString("artworkUrl"),
            durationMs: call.getDouble("durationMs") ?? 0,
            songKey: call.getString("songKey")
        )
        call.resolve()
    }

    @objc func clearNowPlaying(_ call: CAPPluginCall) {
        FoliaNowPlayingController.shared.clear()
        call.resolve()
    }

    // MARK: - 工具
}

extension FoliaAudioSessionSettings {
    static func configureCategory() {
        let session = AVAudioSession.sharedInstance()
        // 播放类目：静音键拨下也出声，锁屏后继续放（配合 Info.plist 的 audio 后台模式）。
        try? session.setCategory(
            .playback,
            mode: .default,
            options: mixWithOthers ? [.mixWithOthers] : []
        )
    }

    /// 真正出声前才激活会话。
    static func activate() {
        configureCategory()
        try? AVAudioSession.sharedInstance().setActive(true)
    }
}
