import AVFoundation
import Capacitor
import Foundation

// 当前文件：用一台 AVPlayer 执行基础播放协议，并在状态边界向 Web 回报。

enum FoliaIosPlayerError: LocalizedError {
    case invalidSource
    case noSource

    var errorDescription: String? {
        switch self {
        case .invalidSource: return "A valid HTTP(S) or file audio URL is required"
        case .noSource: return "No audio source is loaded"
        }
    }
}

enum FoliaIosPrepareResult {
    case ready
    case superseded
    case failed(String)
}

final class FoliaIosPlayerCoordinator: NSObject {
    private let eventSink: (JSObject) -> Void
    private var nowPlaying: FoliaNowPlayingController!
    private var player: AVPlayer?
    private var statusObservation: NSKeyValueObservation?
    private var timeControlObservation: NSKeyValueObservation?
    private var itemObservers: [NSObjectProtocol] = []
    private var sessionObservers: [NSObjectProtocol] = []
    private var prepareCompletion: ((FoliaIosPrepareResult) -> Void)?
    private var generation = 0
    private var songKey: String?
    private var sourceToken: String?
    private var repeatMode = 0
    private var speed: Float = 1
    private var volume: Float = 1
    private var startPositionMs = 0.0
    private var playWhenReady = false
    private var resumeAfterInterruption = false
    private var endedSent = false
    private var lastStateEvent = ""
    private var metadata = FoliaNowPlayingMetadata(title: "", artist: "", album: "", artworkUrl: nil)

    init(eventSink: @escaping (JSObject) -> Void) {
        self.eventSink = eventSink
        super.init()
        nowPlaying = FoliaNowPlayingController(
            onPlay: { [weak self] in self?.runOnMain { try? self?.play() } },
            onPause: { [weak self] in self?.runOnMain { self?.pause() } },
            onSeek: { [weak self] positionMs in
                self?.runOnMain { self?.seek(positionMs: positionMs, completion: { _ in }) }
            }
        )
        installSessionObservers()
    }

    deinit {
        for observer in itemObservers + sessionObservers {
            NotificationCenter.default.removeObserver(observer)
        }
        statusObservation?.invalidate()
        timeControlObservation?.invalidate()
    }

    /// 所有非快照方法都由插件切到主线程调用；AVPlayer 与 MediaPlayer 不在多条线程上同时改。
    func prepare(
        url rawValue: String,
        startPositionMs: Double,
        repeatMode: Int,
        songKey: String?,
        sourceToken: String?,
        metadata: FoliaNowPlayingMetadata,
        completion: @escaping (FoliaIosPrepareResult) -> Void
    ) {
        finishPrepare(.superseded)
        generation += 1
        let ticket = generation
        clearPlayer()
        self.startPositionMs = max(0, startPositionMs)
        self.repeatMode = repeatMode
        self.songKey = songKey
        self.sourceToken = sourceToken
        self.metadata = metadata
        resumeAfterInterruption = false

        guard
            let url = URL(string: rawValue),
            let scheme = url.scheme?.lowercased(),
            scheme == "http" || scheme == "https" || scheme == "file"
        else {
            completion(.failed(FoliaIosPlayerError.invalidSource.localizedDescription))
            return
        }

        do {
            try configureAudioSession()
        } catch {
            completion(.failed(error.localizedDescription))
            return
        }

        let item = AVPlayerItem(asset: AVURLAsset(url: url))
        let player = AVPlayer(playerItem: item)
        player.automaticallyWaitsToMinimizeStalling = true
        player.volume = volume
        player.defaultRate = speed
        self.player = player
        prepareCompletion = completion
        observe(item: item, player: player, ticket: ticket)
        emitState("buffering", force: true)
    }

    func play() throws {
        guard let player else { throw FoliaIosPlayerError.noSource }
        resumeAfterInterruption = false
        playWhenReady = true
        endedSent = false
        try configureAudioSession()
        player.playImmediately(atRate: speed)
        if player.timeControlStatus == .waitingToPlayAtSpecifiedRate {
            emitState("buffering")
        }
        updateNowPlaying()
    }

    func pause() {
        resumeAfterInterruption = false
        playWhenReady = false
        player?.pause()
        emitState("paused")
    }

    func stop() {
        finishPrepare(.superseded)
        generation += 1
        playWhenReady = false
        resumeAfterInterruption = false
        clearPlayer()
        songKey = nil
        sourceToken = nil
        emitState("idle", force: true)
        nowPlaying.clear()
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    func release() {
        stop()
    }

    func seek(positionMs: Double, completion: @escaping (Error?) -> Void) {
        guard let player, let item = player.currentItem else {
            completion(FoliaIosPlayerError.noSource)
            return
        }
        let ticket = generation
        let target = CMTime(seconds: max(0, positionMs / 1000), preferredTimescale: 1000)
        endedSent = false
        lastStateEvent = ""
        item.seek(to: target, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
            DispatchQueue.main.async {
                guard let self, self.generation == ticket, self.player?.currentItem === item else { return }
                self.emitState("seeked", force: true)
                completion(nil)
            }
        }
    }

    func setVolume(_ value: Double) {
        volume = Float(min(1, max(0, value)))
        player?.volume = volume
    }

    func setSpeed(_ value: Double) {
        speed = Float(min(4, max(0.1, value)))
        player?.defaultRate = speed
        if playWhenReady, player?.currentItem?.status == .readyToPlay {
            player?.rate = speed
        }
        updateNowPlaying()
    }

    func setRepeatMode(_ value: Int) {
        repeatMode = value
    }

    func snapshot() -> JSObject {
        var result: JSObject = [
            "positionMs": positionMs(),
            "durationMs": durationMs(),
            "playing": player?.timeControlStatus == .playing,
            "buffering": player?.timeControlStatus == .waitingToPlayAtSpecifiedRate,
            "speed": speed
        ]
        if let songKey { result["songKey"] = songKey }
        if let sourceToken { result["sourceToken"] = sourceToken }
        return result
    }

    private func observe(item: AVPlayerItem, player: AVPlayer, ticket: Int) {
        statusObservation = item.observe(\.status, options: [.initial, .new]) { [weak self, weak item] observed, _ in
            DispatchQueue.main.async {
                guard let self, let item, self.generation == ticket, self.player?.currentItem === item else { return }
                self.handleItemStatus(observed.status, item: item, ticket: ticket)
            }
        }
        timeControlObservation = player.observe(\.timeControlStatus, options: [.new]) { [weak self, weak player] observed, _ in
            DispatchQueue.main.async {
                guard let self, let player, self.player === player, self.generation == ticket else { return }
                self.handleTimeControl(observed.timeControlStatus)
            }
        }

        let center = NotificationCenter.default
        itemObservers.append(center.addObserver(
            forName: .AVPlayerItemDidPlayToEndTime,
            object: item,
            queue: .main
        ) { [weak self] _ in
            guard let self, self.generation == ticket else { return }
            self.handleEnded()
        })
        itemObservers.append(center.addObserver(
            forName: .AVPlayerItemFailedToPlayToEndTime,
            object: item,
            queue: .main
        ) { [weak self] notification in
            guard let self, self.generation == ticket else { return }
            let error = notification.userInfo?[AVPlayerItemFailedToPlayToEndTimeErrorKey] as? Error
            self.handlePlaybackError(error)
        })
    }

    private func handleItemStatus(_ status: AVPlayerItem.Status, item: AVPlayerItem, ticket: Int) {
        switch status {
        case .readyToPlay:
            guard prepareCompletion != nil else { return }
            statusObservation?.invalidate()
            statusObservation = nil
            let finish = { [weak self] in
                guard let self, self.generation == ticket, self.player?.currentItem === item else { return }
                self.finishPrepare(.ready)
                self.emitState("ready", force: true)
            }
            if startPositionMs > 0 {
                let target = CMTime(seconds: startPositionMs / 1000, preferredTimescale: 1000)
                item.seek(to: target, toleranceBefore: .zero, toleranceAfter: .zero) { _ in finish() }
            } else {
                finish()
            }
        case .failed:
            handlePlaybackError(item.error)
        default:
            break
        }
    }

    private func handleTimeControl(_ status: AVPlayerTimeControlStatus) {
        switch status {
        case .playing:
            emitState("playing")
        case .waitingToPlayAtSpecifiedRate:
            if playWhenReady { emitState("buffering") }
        case .paused:
            if !playWhenReady, player?.currentItem?.status == .readyToPlay {
                emitState("paused")
            }
        @unknown default:
            break
        }
    }

    private func handleEnded() {
        if repeatMode == 1, let item = player?.currentItem {
            let shouldResume = playWhenReady
            item.seek(to: .zero, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
                DispatchQueue.main.async {
                    guard let self else { return }
                    self.endedSent = false
                    self.emitState("seeked", force: true)
                    if shouldResume { try? self.play() }
                }
            }
            return
        }
        playWhenReady = false
        guard !endedSent else { return }
        endedSent = true
        emitState("ended", force: true)
    }

    private func handlePlaybackError(_ error: Error?) {
        let message = error?.localizedDescription ?? "The audio source could not be played"
        playWhenReady = false
        finishPrepare(.failed(message))
        emitState("error", force: true, message: message)
    }

    private func finishPrepare(_ result: FoliaIosPrepareResult) {
        let completion = prepareCompletion
        prepareCompletion = nil
        completion?(result)
    }

    private func clearPlayer() {
        statusObservation?.invalidate()
        statusObservation = nil
        timeControlObservation?.invalidate()
        timeControlObservation = nil
        for observer in itemObservers {
            NotificationCenter.default.removeObserver(observer)
        }
        itemObservers.removeAll()
        player?.pause()
        player?.replaceCurrentItem(with: nil)
        player = nil
        lastStateEvent = ""
        endedSent = false
    }

    private func emitState(_ type: String, force: Bool = false, message: String? = nil) {
        if !force, lastStateEvent == type { return }
        lastStateEvent = type
        let playing = player?.timeControlStatus == .playing
        var event: JSObject = [
            "type": type,
            "positionMs": positionMs(),
            "durationMs": durationMs(),
            "wallMs": Date().timeIntervalSince1970 * 1000,
            "playing": playing,
            "buffering": player?.timeControlStatus == .waitingToPlayAtSpecifiedRate
        ]
        if let songKey { event["songKey"] = songKey }
        if let sourceToken { event["sourceToken"] = sourceToken }
        if let message { event["message"] = message }
        eventSink(event)
        updateNowPlaying()
    }

    private func updateNowPlaying() {
        nowPlaying.update(
            metadata: metadata,
            durationMs: durationMs(),
            positionMs: positionMs(),
            speed: speed,
            playing: player?.timeControlStatus == .playing
        )
    }

    private func positionMs() -> Double {
        guard let seconds = player?.currentTime().seconds, seconds.isFinite else { return 0 }
        return max(0, seconds * 1000)
    }

    private func durationMs() -> Double {
        guard let seconds = player?.currentItem?.duration.seconds, seconds.isFinite else { return 0 }
        return max(0, seconds * 1000)
    }

    private func configureAudioSession() throws {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playback, mode: .default, options: [])
        try session.setActive(true)
    }

    private func installSessionObservers() {
        let center = NotificationCenter.default
        let session = AVAudioSession.sharedInstance()
        sessionObservers.append(center.addObserver(
            forName: AVAudioSession.interruptionNotification,
            object: session,
            queue: .main
        ) { [weak self] notification in
            self?.handleInterruption(notification)
        })
        sessionObservers.append(center.addObserver(
            forName: AVAudioSession.routeChangeNotification,
            object: session,
            queue: .main
        ) { [weak self] notification in
            guard
                let rawReason = notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
                AVAudioSession.RouteChangeReason(rawValue: rawReason) == .oldDeviceUnavailable
            else { return }
            self?.pause()
        })
    }

    private func handleInterruption(_ notification: Notification) {
        guard
            let rawType = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
            let type = AVAudioSession.InterruptionType(rawValue: rawType)
        else { return }
        switch type {
        case .began:
            resumeAfterInterruption = playWhenReady
            playWhenReady = false
            player?.pause()
            emitState("paused", force: true)
        case .ended:
            let rawOptions = notification.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
            let options = AVAudioSession.InterruptionOptions(rawValue: rawOptions)
            if resumeAfterInterruption, options.contains(.shouldResume) {
                resumeAfterInterruption = false
                try? play()
            }
        @unknown default:
            break
        }
    }

    private func runOnMain(_ action: @escaping () -> Void) {
        if Thread.isMainThread {
            action()
        } else {
            DispatchQueue.main.async(execute: action)
        }
    }
}
