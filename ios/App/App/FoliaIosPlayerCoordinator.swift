import AVFoundation
import MediaPlayer
import UIKit

// 当前文件：iOS 原生播放内核（AVPlayer）。与 Web 侧的 FoliaNativePlayer 协议一一对应。
//
// 只实现基础传输能力：装源 / 播放 / 暂停 / 停止 / seek / 音量 / 倍速 / 循环 / 快照。
// 均衡器、频谱、人声分离与音频链路诊断是 Android DSP 链独有的，这里不假装实现
// （Web 侧由 nativePlayerCapabilities 判定）。
//
// 事件只在状态边界过桥（ready / playing / paused / buffering / ended / seeked / error / idle），
// 位置由 Web 侧按墙钟从最后一次状态插值 —— 与 Android 侧同一套时钟约定。
// `wallMs` 是事件生成时刻（Unix 毫秒），Web 侧据此对齐歌词时钟。

/// 一条播放事件。字段名与 `src/services/playbackEngine/nativePlayerPlugin.ts` 的 NativePlaybackEvent 对齐。
struct FoliaPlaybackEventPayload {
    var type: String
    var positionMs: Double = 0
    var durationMs: Double = 0
    var playing: Bool = false
    var buffering: Bool = false
    var message: String?

    func dictionary(songKey: String?, sourceToken: String?) -> [String: Any] {
        var payload: [String: Any] = [
            "type": type,
            "positionMs": positionMs,
            "durationMs": durationMs,
            "wallMs": Int64(Date().timeIntervalSince1970 * 1000),
            "playing": playing,
            "buffering": buffering,
        ]
        if let songKey, !songKey.isEmpty { payload["songKey"] = songKey }
        if let sourceToken, !sourceToken.isEmpty { payload["sourceToken"] = sourceToken }
        if let message { payload["message"] = message }
        return payload
    }
}

final class FoliaIosPlayerCoordinator: NSObject {
    /// 与重复模式常量对齐：0 关闭 / 1 单曲 / 2 列表（列表循环由 Web 的队列推进实现）。
    private(set) var repeatMode: Int = 0

    private let player = AVPlayer()
    private var currentItem: AVPlayerItem?
    private var itemStatusObservation: NSKeyValueObservation?
    private var durationObservation: NSKeyValueObservation?
    private var timeControlObservation: NSKeyValueObservation?
    private var endObserver: NSObjectProtocol?
    private var failedObserver: NSObjectProtocol?
    private var stalledObserver: NSObjectProtocol?
    private var timeObserver: Any?

    private(set) var songKey: String?
    private(set) var sourceToken: String?
    private(set) var currentUrl: String?

    /// 装源代数：旧 item 的迟到回调 / 事件全部按它丢弃。
    private var generation: Int = 0
    /// 已经发过 ended（系统随即会把 timeControlStatus 翻成 paused，别再多发一条 paused）。
    private var endedGeneration: Int = -1
    private var pendingStartMs: Int64?
    private var lastEmittedPlaying = false
    private var speed: Float = 1
    private var isReleased = false
    /// stop() 期间抑制 timeControlStatus 派生的 paused：stop 自己只发一条 idle。
    private var suppressTimeControlEvents = false

    /// 事件在**生成那一刻**就固化成字典：songKey / sourceToken / wallMs 不能在派发到主线程后再取，
    /// 否则旧 item 的迟到事件会被贴上新的身份，过桥耗时也会被低估。
    var onEvent: (([String: Any]) -> Void)?

    /// 此刻是否真的在出声（锁屏的播放 / 暂停按钮用它决定按哪一个）。
    var isPlaying: Bool { player.timeControlStatus == .playing }

    override init() {
        super.init()
        player.actionAtItemEnd = .pause
        // 每 1 秒把位置同步给锁屏；系统按 rate 自己外推，这里只是校正。
        timeObserver = player.addPeriodicTimeObserver(
            forInterval: CMTime(seconds: 1, preferredTimescale: 1000),
            queue: .main
        ) { [weak self] _ in
            self?.refreshNowPlayingClock()
        }
        observeTimeControlStatus()
    }

    deinit {
        releasePlayer()
    }

    // MARK: - 命令

    func prepare(
        url: String,
        startPositionMs: Int64?,
        repeatMode: Int?,
        songKey: String?,
        sourceToken: String?
    ) -> Bool {
        guard let parsed = URL(string: url) else { return false }
        generation += 1
        let preparedGeneration = generation
        teardownItem()

        self.songKey = songKey
        self.sourceToken = sourceToken
        currentUrl = url
        if let repeatMode { self.repeatMode = repeatMode }

        let asset = AVURLAsset(url: parsed)
        let item = AVPlayerItem(asset: asset)
        currentItem = item
        pendingStartMs = startPositionMs
        endedGeneration = -1
        lastEmittedPlaying = false

        observe(item: item, generation: preparedGeneration)
        player.replaceCurrentItem(with: item)
        emit(.init(type: "buffering", positionMs: Double(startPositionMs ?? 0), buffering: true))
        return true
    }

    func play() {
        guard currentItem != nil else { return }
        endedGeneration = -1
        // 所有起播路径（界面、锁屏、耳机、打断结束后的恢复）都要经过这里激活音频会话。
        FoliaAudioSessionSettings.activate()
        // 已经播到尾部（单曲队列循环 / 播完再按播放）：AVPlayer 停在末尾，先回到 0。
        let duration = durationMs()
        if duration > 0 && positionMs() >= duration - 500 {
            player.seek(to: .zero, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
                guard let self else { return }
                self.player.play()
                if self.speed != 1 { self.player.rate = self.speed }
                self.emit(.init(type: "seeked", positionMs: 0, durationMs: self.durationMs(), playing: true))
            }
            return
        }
        player.play()
        // AVPlayer 的 rate 同时承担「在播」与「倍速」：暂停时不能先把 rate 设上去。
        if speed != 1 { player.rate = speed }
    }

    func pause() {
        guard currentItem != nil else { return }
        let wasPlaying = player.timeControlStatus != .paused
        // 必须在 pause() 之前清：KVO 是同步回调，晚一步就会先发一条 paused。
        lastEmittedPlaying = false
        player.pause()
        if wasPlaying {
            emit(.init(type: "paused", positionMs: positionMs(), durationMs: durationMs(), playing: false))
        }
    }

    func stop() {
        generation += 1
        // stop 自己收尾：期间 timeControlStatus 翻 paused 不再单独发事件。
        suppressTimeControlEvents = true
        lastEmittedPlaying = false
        player.pause()
        teardownItem()
        currentUrl = nil
        songKey = nil
        sourceToken = nil
        player.replaceCurrentItem(with: nil)
        endedGeneration = -1
        FoliaNowPlayingController.shared.clear()
        emit(.init(type: "idle", playing: false))
        suppressTimeControlEvents = false
        // 停止后把会话还给别人；暂停不释放，锁屏还能继续放。
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    /// 返回是否真的跳了。被新的装源取代时也会回调 completion，只是 `finished` 为 false。
    func seek(toMs: Int64, completion: @escaping (Bool) -> Void) {
        guard currentItem != nil else {
            completion(false)
            return
        }
        let targetGeneration = generation
        let clamped = max(0, toMs)
        let target = CMTime(value: CMTimeValue(clamped), timescale: 1000)
        player.seek(to: target, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] finished in
            guard let self else {
                completion(false)
                return
            }
            // 已经换源：这次 seek 作废，但必须 resolve，否则 Web 的命令链永远卡住。
            guard targetGeneration == self.generation else {
                completion(false)
                return
            }
            self.endedGeneration = -1
            self.emit(.init(
                type: "seeked",
                positionMs: Double(clamped),
                durationMs: self.durationMs(),
                playing: self.player.timeControlStatus == .playing,
                buffering: self.player.timeControlStatus == .waitingToPlayAtSpecifiedRate
            ))
            completion(finished)
        }
    }

    func setVolume(_ volume: Float) {
        player.volume = max(0, min(1, volume))
    }

    func setSpeed(_ speed: Float) {
        guard currentItem != nil else { return }
        let clamped = max(0.1, min(4, speed))
        self.speed = clamped
        // 暂停时只记住速率，等下一次 play() 再应用；播放中直接换速率。
        if player.timeControlStatus == .playing {
            player.rate = clamped
        }
    }

    func setRepeatMode(_ mode: Int) {
        repeatMode = mode
    }

    func snapshot() -> [String: Any] {
        [
            "positionMs": positionMs(),
            "durationMs": durationMs(),
            "playing": player.timeControlStatus == .playing,
            "buffering": player.timeControlStatus == .waitingToPlayAtSpecifiedRate,
            "speed": Double(speed),
            "songKey": songKey ?? "",
            "sourceToken": sourceToken ?? "",
        ]
    }

    func releasePlayer() {
        guard !isReleased else { return }
        isReleased = true
        generation += 1
        if let timeObserver {
            player.removeTimeObserver(timeObserver)
            self.timeObserver = nil
        }
        teardownItem()
        player.replaceCurrentItem(with: nil)
        FoliaNowPlayingController.shared.clear()
    }

    /// 锁屏 / 控制中心拖动进度条时直接跳，不必等 Web 回话。
    func seekFromSystem(positionMs: Int64) {
        seek(toMs: positionMs) { _ in }
    }

    // MARK: - 观察

    private func observe(item: AVPlayerItem, generation: Int) {
        itemStatusObservation = item.observe(\.status, options: [.initial, .new]) { [weak self] observed, _ in
            guard let self, generation == self.generation else { return }
            switch observed.status {
            case .readyToPlay:
                let resumedAtMs = self.applyPendingStartIfNeeded()
                self.emit(.init(
                    type: "ready",
                    positionMs: resumedAtMs ?? self.positionMs(),
                    durationMs: self.durationMs(),
                    playing: self.player.timeControlStatus == .playing,
                    buffering: false
                ))
                self.updateNowPlayingStaticInfo()
                self.refreshNowPlayingClock()
            case .failed:
                self.emit(.init(
                    type: "error",
                    positionMs: self.positionMs(),
                    durationMs: self.durationMs(),
                    message: observed.error?.localizedDescription ?? "AVPlayerItem failed"
                ))
            default:
                break
            }
        }
        durationObservation = item.observe(\.duration, options: [.new]) { [weak self] observed, _ in
            guard let self, generation == self.generation else { return }
            let seconds = CMTimeGetSeconds(observed.duration)
            guard seconds.isFinite, seconds > 0 else { return }
            self.emit(.init(
                type: "ready",
                positionMs: self.positionMs(),
                durationMs: seconds * 1000,
                playing: self.player.timeControlStatus == .playing
            ))
        }

        endObserver = NotificationCenter.default.addObserver(
            forName: .AVPlayerItemDidPlayToEndTime,
            object: item,
            queue: .main
        ) { [weak self] _ in
            guard let self, generation == self.generation else { return }
            self.handleItemEnd(generation: generation)
        }
        failedObserver = NotificationCenter.default.addObserver(
            forName: .AVPlayerItemFailedToPlayToEndTime,
            object: item,
            queue: .main
        ) { [weak self] note in
            guard let self, generation == self.generation else { return }
            let error = note.userInfo?[AVPlayerItemFailedToPlayToEndTimeErrorKey] as? Error
            self.emit(.init(
                type: "error",
                positionMs: self.positionMs(),
                message: error?.localizedDescription ?? "playback failed"
            ))
        }
        stalledObserver = NotificationCenter.default.addObserver(
            forName: .AVPlayerItemPlaybackStalled,
            object: item,
            queue: .main
        ) { [weak self] _ in
            guard let self, generation == self.generation else { return }
            self.emit(.init(
                type: "buffering",
                positionMs: self.positionMs(),
                durationMs: self.durationMs(),
                playing: self.player.timeControlStatus == .playing,
                buffering: true
            ))
        }
    }

    private func observeTimeControlStatus() {
        timeControlObservation = player.observe(\.timeControlStatus, options: [.new]) { [weak self] observed, _ in
            guard let self, self.currentItem != nil else { return }
            switch observed.timeControlStatus {
            case .playing:
                self.endedGeneration = -1
                self.lastEmittedPlaying = true
                self.emit(.init(
                    type: "playing",
                    positionMs: self.positionMs(),
                    durationMs: self.durationMs(),
                    playing: true
                ))
                self.refreshNowPlayingClock()
            case .paused:
                if self.suppressTimeControlEvents {
                    break
                }
                if self.lastEmittedPlaying && self.endedGeneration != self.generation {
                    self.lastEmittedPlaying = false
                    self.emit(.init(
                        type: "paused",
                        positionMs: self.positionMs(),
                        durationMs: self.durationMs(),
                        playing: false
                    ))
                }
                self.refreshNowPlayingClock()
            case .waitingToPlayAtSpecifiedRate:
                self.emit(.init(
                    type: "buffering",
                    positionMs: self.positionMs(),
                    durationMs: self.durationMs(),
                    playing: false,
                    buffering: true
                ))
            @unknown default:
                break
            }
        }
    }

    /// 返回这次要续播到的位置（没有续播就是 nil）。seek 完成后会补一条 seeked，
    /// 让 Web 的只进不退时钟与歌词一起落到真实位置。
    private func applyPendingStartIfNeeded() -> Double? {
        guard let start = pendingStartMs, start > 0 else {
            pendingStartMs = nil
            return nil
        }
        pendingStartMs = nil
        let targetGeneration = generation
        player.seek(to: CMTime(value: CMTimeValue(start), timescale: 1000), toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] finished in
            guard let self, finished, targetGeneration == self.generation else { return }
            self.emit(.init(
                type: "seeked",
                positionMs: self.positionMs(),
                durationMs: self.durationMs(),
                playing: self.player.timeControlStatus == .playing,
                buffering: self.player.timeControlStatus == .waitingToPlayAtSpecifiedRate
            ))
        }
        return Double(start)
    }

    private func handleItemEnd(generation: Int) {
        endedGeneration = generation
        lastEmittedPlaying = false
        if repeatMode == 1 {
            player.seek(to: .zero, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
                guard let self, generation == self.generation else { return }
                self.endedGeneration = -1
                self.player.play()
                self.emit(.init(
                    type: "seeked",
                    positionMs: 0,
                    durationMs: self.durationMs(),
                    playing: true
                ))
            }
            return
        }
        emit(.init(
            type: "ended",
            positionMs: durationMs(),
            durationMs: durationMs(),
            playing: false
        ))
        FoliaNowPlayingController.shared.updateClock(positionMs: durationMs(), durationMs: durationMs(), rate: 0)
    }

    private func teardownItem() {
        itemStatusObservation?.invalidate()
        itemStatusObservation = nil
        durationObservation?.invalidate()
        durationObservation = nil
        for observer in [endObserver, failedObserver, stalledObserver] {
            if let observer { NotificationCenter.default.removeObserver(observer) }
        }
        endObserver = nil
        failedObserver = nil
        stalledObserver = nil
        currentItem = nil
    }

    // MARK: - 工具

    private func emit(_ event: FoliaPlaybackEventPayload) {
        // 身份与时刻都在这里固化，派发到主线程后不再读可变字段。
        let payload = event.dictionary(songKey: songKey, sourceToken: sourceToken)
        onEvent?(payload)
        FoliaNowPlayingController.shared.updateClock(
            positionMs: event.positionMs,
            durationMs: event.durationMs,
            rate: event.type == "playing" ? Double(player.rate) : 0
        )
    }

    private func positionMs() -> Double {
        let seconds = CMTimeGetSeconds(player.currentTime())
        return seconds.isFinite && seconds > 0 ? seconds * 1000 : 0
    }

    private func durationMs() -> Double {
        guard let item = currentItem else { return 0 }
        let seconds = CMTimeGetSeconds(item.duration)
        return seconds.isFinite && seconds > 0 ? seconds * 1000 : 0
    }

    private func refreshNowPlayingClock() {
        guard currentItem != nil else { return }
        FoliaNowPlayingController.shared.updateClock(
            positionMs: positionMs(),
            durationMs: durationMs(),
            rate: player.timeControlStatus == .playing ? Double(player.rate) : 0
        )
    }

    private func updateNowPlayingStaticInfo() {
        FoliaNowPlayingController.shared.refreshStaticInfoIfNeeded()
    }
}
