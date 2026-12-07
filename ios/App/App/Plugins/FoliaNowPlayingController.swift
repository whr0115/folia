import Foundation
import MediaPlayer
import UIKit

// 当前文件：同步锁屏与控制中心元数据，并接收系统播放、暂停和进度命令。

struct FoliaNowPlayingMetadata {
    let title: String
    let artist: String
    let album: String
    let artworkUrl: String?
}

final class FoliaNowPlayingController {
    private let infoCenter = MPNowPlayingInfoCenter.default()
    private let commandCenter = MPRemoteCommandCenter.shared()
    private var commandTargets: [(command: MPRemoteCommand, target: Any)] = []
    private var metadataIdentity = ""
    private var artworkGeneration = 0

    init(onPlay: @escaping () -> Void, onPause: @escaping () -> Void, onSeek: @escaping (Double) -> Void) {
        registerCommands(onPlay: onPlay, onPause: onPause, onSeek: onSeek)
    }

    deinit {
        for entry in commandTargets {
            entry.command.removeTarget(entry.target)
        }
        infoCenter.nowPlayingInfo = nil
    }

    func update(
        metadata: FoliaNowPlayingMetadata,
        durationMs: Double,
        positionMs: Double,
        speed: Float,
        playing: Bool
    ) {
        let identity = [metadata.title, metadata.artist, metadata.album, metadata.artworkUrl ?? ""]
            .joined(separator: "\u{1f}")
        if identity != metadataIdentity {
            metadataIdentity = identity
            artworkGeneration += 1
            loadArtwork(metadata.artworkUrl, identity: identity, generation: artworkGeneration)
        }

        var info = infoCenter.nowPlayingInfo ?? [:]
        info[MPMediaItemPropertyTitle] = metadata.title
        info[MPMediaItemPropertyArtist] = metadata.artist
        info[MPMediaItemPropertyAlbumTitle] = metadata.album
        info[MPMediaItemPropertyPlaybackDuration] = max(0, durationMs / 1000)
        info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = max(0, positionMs / 1000)
        info[MPNowPlayingInfoPropertyPlaybackRate] = playing ? speed : 0
        infoCenter.nowPlayingInfo = info
    }

    func clear() {
        artworkGeneration += 1
        metadataIdentity = ""
        infoCenter.nowPlayingInfo = nil
    }

    private func registerCommands(onPlay: @escaping () -> Void, onPause: @escaping () -> Void, onSeek: @escaping (Double) -> Void) {
        commandCenter.playCommand.isEnabled = true
        commandCenter.pauseCommand.isEnabled = true
        commandCenter.changePlaybackPositionCommand.isEnabled = true
        // iOS 首版后台不解析下一首，因此不向系统承诺上一首 / 下一首。
        commandCenter.nextTrackCommand.isEnabled = false
        commandCenter.previousTrackCommand.isEnabled = false

        let playTarget = commandCenter.playCommand.addTarget { _ in
            onPlay()
            return .success
        }
        let pauseTarget = commandCenter.pauseCommand.addTarget { _ in
            onPause()
            return .success
        }
        let seekTarget = commandCenter.changePlaybackPositionCommand.addTarget { event in
            guard let event = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            onSeek(event.positionTime * 1000)
            return .success
        }
        commandTargets = [
            (commandCenter.playCommand, playTarget),
            (commandCenter.pauseCommand, pauseTarget),
            (commandCenter.changePlaybackPositionCommand, seekTarget)
        ]
    }

    private func loadArtwork(_ rawValue: String?, identity: String, generation: Int) {
        guard
            let rawValue,
            let url = URL(string: rawValue),
            let scheme = url.scheme?.lowercased(),
            scheme == "http" || scheme == "https"
        else { return }

        URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
            guard let data, let image = UIImage(data: data) else { return }
            DispatchQueue.main.async {
                guard let self, self.metadataIdentity == identity, self.artworkGeneration == generation else { return }
                var info = self.infoCenter.nowPlayingInfo ?? [:]
                info[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
                self.infoCenter.nowPlayingInfo = info
            }
        }.resume()
    }
}
