import AVFoundation
import MediaPlayer
import UIKit

// 当前文件：iOS 锁屏 / 控制中心 / 车载的「正在播放」与系统媒体键。
//
// 分工：
//   · 播放、暂停、拖动进度 —— 直接在原生播放器上执行（不等 Web，后台也立刻生效）；
//   · 上一首 / 下一首 —— 交给 Web：队列只在 Web 里，原生不认识它；
//   · 标题、歌手、封面、总时长 —— 由 Web 推过来（封面地址由原生下载，JS 不过图）。

final class FoliaNowPlayingController {
    static let shared = FoliaNowPlayingController()

    weak var coordinator: FoliaIosPlayerCoordinator?
    /// 上一首 / 下一首回到 Web 的出口（command 只有 next / previous）。
    var onRemoteCommand: ((String) -> Void)?

    private var title = ""
    private var artist = ""
    private var album = ""
    private var songKey = ""
    private var artworkUrl = ""
    private var durationMs: Double = 0
    private var clockPositionMs: Double = 0
    private var clockRate: Double = 0
    private var artwork: MPMediaItemArtwork?
    private var loadedArtworkUrl = ""
    private var artworkTask: URLSessionDataTask?
    private var configured = false

    private init() {}

    // MARK: - 配置

    func activate(coordinator: FoliaIosPlayerCoordinator, onRemoteCommand: @escaping (String) -> Void) {
        self.coordinator = coordinator
        self.onRemoteCommand = onRemoteCommand
        guard !configured else { return }
        configured = true
        UIApplication.shared.beginReceivingRemoteControlEvents()
        configureCommands()
    }

    private func configureCommands() {
        let center = MPRemoteCommandCenter.shared()
        center.playCommand.isEnabled = true
        center.playCommand.addTarget { [weak self] _ in
            self?.coordinator?.play()
            return .success
        }
        center.pauseCommand.isEnabled = true
        center.pauseCommand.addTarget { [weak self] _ in
            self?.coordinator?.pause()
            return .success
        }
        center.togglePlayPauseCommand.isEnabled = true
        center.togglePlayPauseCommand.addTarget { [weak self] _ in
            guard let self, let coordinator = self.coordinator else { return .commandFailed }
            if coordinator.isPlaying { coordinator.pause() } else { coordinator.play() }
            return .success
        }
        center.stopCommand.isEnabled = true
        center.stopCommand.addTarget { [weak self] _ in
            self?.coordinator?.pause()
            return .success
        }
        center.changePlaybackPositionCommand.isEnabled = true
        center.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard
                let self,
                let positionEvent = event as? MPChangePlaybackPositionCommandEvent
            else { return .commandFailed }
            self.coordinator?.seekFromSystem(positionMs: Int64(positionEvent.positionTime * 1000))
            return .success
        }
        center.nextTrackCommand.isEnabled = true
        center.nextTrackCommand.addTarget { [weak self] _ in
            self?.onRemoteCommand?("next")
            return .success
        }
        center.previousTrackCommand.isEnabled = true
        center.previousTrackCommand.addTarget { [weak self] _ in
            self?.onRemoteCommand?("previous")
            return .success
        }
    }

    // MARK: - 元数据

    func updateMetadata(
        title: String,
        artist: String,
        album: String,
        artworkUrl: String?,
        durationMs: Double,
        songKey: String?
    ) {
        guard Thread.isMainThread else {
            DispatchQueue.main.async { [weak self] in
                self?.updateMetadata(
                    title: title,
                    artist: artist,
                    album: album,
                    artworkUrl: artworkUrl,
                    durationMs: durationMs,
                    songKey: songKey
                )
            }
            return
        }
        self.title = title
        self.artist = artist
        self.album = album
        self.songKey = songKey ?? ""
        if durationMs > 0 { self.durationMs = durationMs }
        let nextArtworkUrl = artworkUrl ?? ""
        if nextArtworkUrl != self.artworkUrl {
            self.artworkUrl = nextArtworkUrl
            if nextArtworkUrl.isEmpty {
                artwork = nil
                loadedArtworkUrl = ""
            } else if nextArtworkUrl != loadedArtworkUrl {
                loadArtwork(from: nextArtworkUrl)
            }
        }
        publish()
    }

    /// 位置 / 速率同步。系统按 rate 自己外推，这里只在状态边界校正。
    func updateClock(positionMs: Double, durationMs: Double, rate: Double) {
        guard Thread.isMainThread else {
            DispatchQueue.main.async { [weak self] in
                self?.updateClock(positionMs: positionMs, durationMs: durationMs, rate: rate)
            }
            return
        }
        if positionMs >= 0 { clockPositionMs = positionMs }
        if durationMs > 0 { self.durationMs = durationMs }
        clockRate = rate
        publish()
    }

    /// 装源 ready 之后补一次：封面可能已经下好，或时长刚刚拿到。
    func refreshStaticInfoIfNeeded() {
        guard Thread.isMainThread else {
            DispatchQueue.main.async { [weak self] in self?.refreshStaticInfoIfNeeded() }
            return
        }
        if artworkUrl != loadedArtworkUrl && !artworkUrl.isEmpty && artwork == nil {
            loadArtwork(from: artworkUrl)
        }
        publish()
    }

    func clear() {
        guard Thread.isMainThread else {
            DispatchQueue.main.async { [weak self] in self?.clear() }
            return
        }
        artworkTask?.cancel()
        artworkTask = nil
        title = ""
        artist = ""
        album = ""
        songKey = ""
        artworkUrl = ""
        artwork = nil
        loadedArtworkUrl = ""
        durationMs = 0
        clockPositionMs = 0
        clockRate = 0
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
    }

    // MARK: - 发布

    private func publish() {
        guard !title.isEmpty else {
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            return
        }
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: title,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: clockPositionMs / 1000,
            MPNowPlayingInfoPropertyPlaybackRate: clockRate,
            MPNowPlayingInfoPropertyMediaType: NSNumber(value: MPNowPlayingInfoMediaType.audio.rawValue),
        ]
        if !artist.isEmpty { info[MPMediaItemPropertyArtist] = artist }
        if !album.isEmpty { info[MPMediaItemPropertyAlbumTitle] = album }
        if durationMs > 0 { info[MPMediaItemPropertyPlaybackDuration] = durationMs / 1000 }
        if !songKey.isEmpty { info[MPNowPlayingInfoPropertyExternalContentIdentifier] = songKey }
        if let artwork { info[MPMediaItemPropertyArtwork] = artwork }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    private func loadArtwork(from urlString: String) {
        guard let url = URL(string: urlString) else { return }
        artworkTask?.cancel()
        artworkTask = URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
            guard let self, let data, let image = UIImage(data: data) else { return }
            DispatchQueue.main.async {
                // 下载期间已经换歌：这份图不再属于当前这首歌，直接丢掉。
                guard self.artworkUrl == urlString else { return }
                self.loadedArtworkUrl = urlString
                self.artwork = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
                self.publish()
            }
        }
        artworkTask?.resume()
    }
}
