import AVFoundation
import Capacitor
import Foundation
import UIKit
import WebKit

// 当前文件：通用原生插件（FoliaNative）的 iOS 最小实现。
//
// 只保留 Web 侧在 iPhone 上真正会走到的几项：
//   · httpRequest —— 不受 CORS 限制的请求，并带上 WKWebView 的 Cookie 与 HTTPCookieStorage 的 Cookie；
//   · 状态栏 / 常亮 / 亮度 / 音频会话这类系统动作；
//   · 应用退出与“退到后台”的空实现（iOS 不允许应用自杀，Web 的 canExitApp 已排除 iOS）。
// Android 专属的下载安装、壁纸视频层、悬浮提示等不在这里，调用方都有平台门控。

@objc(FoliaNativePlugin)
public class FoliaNativePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "FoliaNativePlugin"
    public let jsName = "FoliaNative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "httpRequest", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "exitApp", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "moveToBackground", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setImmersive", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSystemBarsPolicy", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setScreenAwake", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setDisplayBoost", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setAudioFocusPolicy", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cookiesSet", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cookiesRemove", returnType: CAPPluginReturnPromise),
    ]

    /// 与 Web 侧 NATIVE_HTTP_MAX_RESPONSE_BYTES 对齐：接口 JSON 远小于 8MiB。
    private static let defaultMaxBytes = 8 * 1024 * 1024
    private static let defaultTimeoutMs = 45_000
    /// 提亮前的系统亮度，关闭「HDR 投影」时还回去。
    private var originalBrightness: CGFloat?
    /// 走代理的会话：需要在跨域重定向时丢掉 Cookie / Authorization。
    private lazy var session: URLSession = URLSession(
        configuration: .default,
        delegate: self,
        delegateQueue: nil
    )

    // MARK: - HTTP

    @objc func httpRequest(_ call: CAPPluginCall) {
        guard let urlString = call.getString("url"), let url = URL(string: urlString) else {
            call.reject("invalid url")
            return
        }
        let method = (call.getString("method") ?? "GET").uppercased()
        let timeoutMs = call.getDouble("timeoutMs") ?? Double(Self.defaultTimeoutMs)
        let maxBytes = call.getInt("maxBytes") ?? Self.defaultMaxBytes
        let responseMode = call.getString("responseMode") ?? "auto"
        var headers: [String: String] = [:]
        if let rawHeaders = call.getObject("headers") {
            for (name, value) in rawHeaders {
                if let text = value as? String { headers[name] = text }
            }
        }

        var body: Data?
        if let base64 = call.getString("bodyBase64"), !base64.isEmpty {
            body = Data(base64Encoded: base64)
        } else if let text = call.getString("bodyText"), !text.isEmpty {
            body = text.data(using: .utf8)
        }

        gatherCookies(for: url) { cookies in
            var request = URLRequest(url: url)
            request.httpMethod = method
            request.timeoutInterval = max(1, timeoutMs / 1000)
            // URLSession 会自己带 HTTPCookieStorage 里的 Cookie；这里补上 WKWebView 那一份。
            let cookieHeaders = HTTPCookie.requestHeaderFields(with: cookies)
            for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
            for (name, value) in cookieHeaders {
                // 调用方显式给了 Cookie 时以调用方为准。
                if headers.keys.contains(where: { $0.lowercased() == name.lowercased() }) { continue }
                request.setValue(value, forHTTPHeaderField: name)
            }
            request.httpBody = body

            let task = self.session.dataTask(with: request) { data, response, error in
                if let error {
                    call.reject("request failed: \(error.localizedDescription)")
                    return
                }
                guard let http = response as? HTTPURLResponse else {
                    call.reject("no HTTP response")
                    return
                }
                let payload = data ?? Data()
                if payload.count > maxBytes {
                    call.reject("bridge size limit exceeded (maxBytes=\(maxBytes), got=\(payload.count))")
                    return
                }
                var headerEntries: [[String: String]] = []
                for (name, value) in http.allHeaderFields {
                    headerEntries.append(["name": "\(name)", "value": "\(value)"])
                }
                var result: [String: Any] = [
                    "status": http.statusCode,
                    "headers": headerEntries,
                    "byteLength": payload.count,
                ]
                let wantsText: Bool
                switch responseMode {
                case "text": wantsText = true
                case "base64": wantsText = false
                default:
                    let mime = (http.value(forHTTPHeaderField: "Content-Type") ?? "").lowercased()
                    wantsText = mime.contains("json") || mime.contains("text") || mime.contains("xml")
                        || mime.contains("javascript") || mime.contains("html") || mime.isEmpty
                }
                if wantsText, let text = String(data: payload, encoding: .utf8) {
                    result["bodyText"] = text
                } else {
                    result["bodyBase64"] = payload.base64EncodedString()
                }
                call.resolve(result)
            }
            task.taskDescription = url.host
            task.resume()
        }
    }

    /// 合并两处 Cookie：HTTPCookieStorage（URLSession / 系统）与 WKWebView 的默认存储。
    private func gatherCookies(for url: URL, completion: @escaping ([HTTPCookie]) -> Void) {
        var cookies = HTTPCookieStorage.shared.cookies(for: url) ?? []
        let host = url.host ?? ""
        WKWebsiteDataStore.default().httpCookieStore.getAllCookies { webCookies in
            for cookie in webCookies where Self.domainMatches(host: host, cookieDomain: cookie.domain) {
                if !cookies.contains(where: { $0.name == cookie.name && $0.domain == cookie.domain && $0.path == cookie.path }) {
                    cookies.append(cookie)
                }
            }
            DispatchQueue.main.async { completion(cookies) }
        }
    }

    /// `example.com` 匹配 `.example.com` / `example.com`；子域也能带上父域的 Cookie。
    private static func domainMatches(host: String, cookieDomain: String) -> Bool {
        if cookieDomain.isEmpty { return false }
        let domain = cookieDomain.hasPrefix(".") ? String(cookieDomain.dropFirst()) : cookieDomain
        return host == domain || host.hasSuffix("." + domain)
    }

    // MARK: - 系统动作

    @objc func exitApp(_ call: CAPPluginCall) {
        // iOS 不允许应用主动退出；Web 侧 canExitApp 已经排除了 iOS，这里只是兜底。
        call.resolve()
    }

    @objc func moveToBackground(_ call: CAPPluginCall) {
        // iOS 没有“按 Home 键”的公开 API；返回键在 iPhone 上本来就不存在。
        call.resolve()
    }

    @objc func setImmersive(_ call: CAPPluginCall) {
        let immersive = call.getBool("immersive") ?? false
        DispatchQueue.main.async {
            FoliaBridgeViewController.applyStatusBarHidden(immersive)
        }
        call.resolve()
    }

    @objc func setSystemBarsPolicy(_ call: CAPPluginCall) {
        let hidden = call.getBool("alwaysHidden") ?? false
        DispatchQueue.main.async {
            FoliaBridgeViewController.applyStatusBarHidden(hidden)
        }
        call.resolve()
    }

    @objc func setScreenAwake(_ call: CAPPluginCall) {
        let awake = call.getBool("awake") ?? false
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = awake
        }
        call.resolve()
    }

    @objc func setDisplayBoost(_ call: CAPPluginCall) {
        let boost = call.getBool("boost") ?? false
        DispatchQueue.main.async {
            if boost {
                if self.originalBrightness == nil { self.originalBrightness = UIScreen.main.brightness }
                UIScreen.main.brightness = 1.0
            } else if let original = self.originalBrightness {
                UIScreen.main.brightness = original
                self.originalBrightness = nil
            }
            call.resolve([
                // iOS 没有 WRITE_SETTINGS 这类授权：写入亮度总是允许。
                "systemBrightness": true,
                "canWriteSettings": true,
            ])
        }
    }

    @objc func setAudioFocusPolicy(_ call: CAPPluginCall) {
        let mixWithOthers = call.getBool("mixWithOthers") ?? false
        FoliaAudioSessionSettings.mixWithOthers = mixWithOthers
        FoliaAudioSessionSettings.configureCategory()
        call.resolve()
    }

    // MARK: - Cookie 写入

    @objc func cookiesSet(_ call: CAPPluginCall) {
        guard
            let urlString = call.getString("url"),
            let url = URL(string: urlString),
            let name = call.getString("name")
        else {
            call.reject("url and name are required")
            return
        }
        var properties: [HTTPCookiePropertyKey: Any] = [
            .name: name,
            .value: call.getString("value") ?? "",
            .path: call.getString("path") ?? "/",
            .originURL: url,
        ]
        if let domain = call.getString("domain") { properties[.domain] = domain }
        else if let host = url.host { properties[.domain] = host }
        guard let cookie = HTTPCookie(properties: properties) else {
            call.reject("invalid cookie")
            return
        }
        HTTPCookieStorage.shared.setCookie(cookie)
        WKWebsiteDataStore.default().httpCookieStore.setCookie(cookie) {
            call.resolve(["ok": true])
        }
    }

    @objc func cookiesRemove(_ call: CAPPluginCall) {
        guard
            let urlString = call.getString("url"),
            let url = URL(string: urlString),
            let name = call.getString("name")
        else {
            call.reject("url and name are required")
            return
        }
        let matching = (HTTPCookieStorage.shared.cookies(for: url) ?? []).filter { $0.name == name }
        matching.forEach { HTTPCookieStorage.shared.deleteCookie($0) }
        let host = url.host ?? ""
        WKWebsiteDataStore.default().httpCookieStore.getAllCookies { cookies in
            // 只删这个域下的同名 Cookie：name 可能是通用词（token / uid），不能误删别的站点。
            let webMatching = cookies.filter {
                $0.name == name && Self.domainMatches(host: host, cookieDomain: $0.domain)
            }
            let group = DispatchGroup()
            for cookie in webMatching {
                group.enter()
                WKWebsiteDataStore.default().httpCookieStore.delete(cookie) {
                    group.leave()
                }
            }
            // 删除是异步的：等全部落盘再 resolve，避免调用方紧接着请求时又带上旧 Cookie。
            group.notify(queue: .main) { call.resolve(["ok": true]) }
        }
    }
}

extension FoliaNativePlugin: URLSessionTaskDelegate {
    /// 手动塞进去的 Cookie / Authorization 不能在跨域重定向时跟着走。
    public func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        var next = request
        let originalHost = task.taskDescription ?? ""
        if let nextHost = request.url?.host, !nextHost.isEmpty, nextHost != originalHost {
            next.setValue(nil, forHTTPHeaderField: "Cookie")
            next.setValue(nil, forHTTPHeaderField: "Authorization")
        }
        completionHandler(next)
    }
}
