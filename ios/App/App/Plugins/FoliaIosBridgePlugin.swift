import Capacitor
import Foundation
import WebKit

// 当前文件：为内置平台接口提供 iOS Cookie 与不受 WKWebView CORS 限制的 HTTP 桥。

private let foliaResponseTooLarge = NSError(
    domain: "FoliaIosBridge",
    code: 1,
    userInfo: [NSLocalizedDescriptionKey: "Native HTTP response exceeds the bridge size limit"]
)

private final class FoliaHTTPRequestDelegate: NSObject, URLSessionDataDelegate {
    private let followRedirects: Bool
    private let maxBytes: Int
    private let completion: (Data, URLResponse?, Error?) -> Void
    private var body = Data()
    private var terminalError: Error?
    private var finished = false
    fileprivate var session: URLSession?

    init(
        followRedirects: Bool,
        maxBytes: Int,
        completion: @escaping (Data, URLResponse?, Error?) -> Void
    ) {
        self.followRedirects = followRedirects
        self.maxBytes = maxBytes
        self.completion = completion
    }

    func urlSession(
        _ session: URLSession,
        dataTask: URLSessionDataTask,
        didReceive response: URLResponse,
        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
    ) {
        if response.expectedContentLength > Int64(maxBytes) {
            terminalError = foliaResponseTooLarge
            completionHandler(.cancel)
            finish(session, task: dataTask, error: terminalError)
            return
        }
        completionHandler(.allow)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard !finished else { return }
        if body.count + data.count > maxBytes {
            terminalError = foliaResponseTooLarge
            dataTask.cancel()
            finish(session, task: dataTask, error: terminalError)
            return
        }
        body.append(data)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        finish(session, task: task, error: terminalError ?? error)
    }

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        completionHandler(followRedirects ? request : nil)
    }

    private func finish(_ session: URLSession, task: URLSessionTask, error: Error?) {
        guard !finished else { return }
        finished = true
        let response = task.response
        let result = body
        session.finishTasksAndInvalidate()
        self.session = nil
        completion(result, response, error)
    }
}

@objc(FoliaIosBridgePlugin)
public final class FoliaIosBridgePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "FoliaIosBridgePlugin"
    public let jsName = "FoliaIosBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "cookiesGetAll", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cookiesGet", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cookiesSet", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cookiesRemove", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cookiesRemoveBatch", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "httpRequest", returnType: CAPPluginReturnPromise)
    ]

    private let storage = HTTPCookieStorage.shared
    private let defaultMaxBytes = 8 * 1024 * 1024
    private let hardMaxBytes = 32 * 1024 * 1024

    @objc func cookiesGetAll(_ call: CAPPluginCall) {
        let domain = normalizedDomain(call.getString("domain"))
        let url = cookieURL(call.getString("url"), domain: domain) ?? URL(string: "https://localhost/")!
        let cookies = (storage.cookies(for: url) ?? []).filter { cookie in
            domain == nil || domainMatches(cookie.domain, requested: domain!)
        }
        call.resolve(["cookies": cookies.map(cookiePayload)])
    }

    @objc func cookiesGet(_ call: CAPPluginCall) {
        guard let name = call.getString("name"), !name.isEmpty else {
            call.reject("Missing cookie name")
            return
        }
        let domain = normalizedDomain(call.getString("domain"))
        let url = cookieURL(call.getString("url"), domain: domain) ?? URL(string: "https://localhost/")!
        let cookie = storage.cookies(for: url)?.first { candidate in
            candidate.name == name && (domain == nil || domainMatches(candidate.domain, requested: domain!))
        }
        call.resolve(["cookie": cookie.map(cookiePayload) as Any])
    }

    @objc func cookiesSet(_ call: CAPPluginCall) {
        guard
            let url = cookieURL(call.getString("url"), domain: nil),
            let host = url.host,
            let name = call.getString("name"),
            !name.isEmpty
        else {
            call.reject("Cookie url and name are required")
            return
        }

        let domain = normalizedDomain(call.getString("domain")) ?? host
        var properties: [HTTPCookiePropertyKey: Any] = [
            .name: name,
            .value: call.getString("value") ?? "",
            .domain: domain,
            .path: call.getString("path") ?? "/"
        ]
        if call.getBool("secure") ?? false {
            properties[.secure] = "TRUE"
        }
        if call.getBool("httpOnly") ?? false {
            properties[.httpOnly] = "TRUE"
        }
        if let expirationDate = call.getDouble("expirationDate") {
            properties[.expires] = Date(timeIntervalSince1970: expirationDate)
        }
        guard let cookie = HTTPCookie(properties: properties) else {
            call.reject("Invalid cookie properties")
            return
        }
        storage.setCookie(cookie)
        syncCookieToWebView(cookie)
        call.resolve(["ok": true])
    }

    @objc func cookiesRemove(_ call: CAPPluginCall) {
        guard
            let url = cookieURL(call.getString("url"), domain: nil),
            let name = call.getString("name"),
            !name.isEmpty
        else {
            call.reject("Cookie url and name are required")
            return
        }
        let removed = removeCookies(url: url, name: name)
        call.resolve(["ok": true, "removed": removed])
    }

    @objc func cookiesRemoveBatch(_ call: CAPPluginCall) {
        let entries = call.getArray("entries") ?? []
        var removed = 0
        for case let entry as JSObject in entries {
            guard
                let url = cookieURL(entry["url"] as? String, domain: nil),
                let name = entry["name"] as? String,
                !name.isEmpty
            else { continue }
            removed += removeCookies(url: url, name: name)
        }
        call.resolve(["ok": true, "removed": removed])
    }

    @objc func httpRequest(_ call: CAPPluginCall) {
        guard
            let rawURL = call.getString("url"),
            let url = URL(string: rawURL),
            let scheme = url.scheme?.lowercased(),
            scheme == "http" || scheme == "https"
        else {
            call.reject("A valid HTTP(S) request url is required")
            return
        }

        let method = (call.getString("method") ?? "GET").uppercased()
        let timeoutMs = max(1, call.getInt("timeoutMs") ?? 45_000)
        let maxBytes = min(hardMaxBytes, max(64 * 1024, call.getInt("maxBytes") ?? defaultMaxBytes))
        let redirect = call.getString("redirect") ?? "follow"
        let responseMode = call.getString("responseMode") ?? "auto"
        let bodyText = call.getString("bodyText") ?? ""
        let bodyBase64 = call.getString("bodyBase64") ?? ""

        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = Double(timeoutMs) / 1000
        let headers = call.getObject("headers") ?? [:]
        for (name, rawValue) in headers {
            let value = String(describing: rawValue).filter { !$0.isNewline && $0 != "\0" }
            if !name.isEmpty && !value.isEmpty {
                request.setValue(value, forHTTPHeaderField: name)
            }
        }

        if !bodyBase64.isEmpty {
            guard let bytes = Data(base64Encoded: bodyBase64) else {
                call.reject("Invalid base64 request body")
                return
            }
            request.httpBody = bytes
        } else if !bodyText.isEmpty {
            request.httpBody = Data(bodyText.utf8)
            if request.value(forHTTPHeaderField: "Content-Type") == nil {
                request.setValue("text/plain;charset=UTF-8", forHTTPHeaderField: "Content-Type")
            }
        } else if ["POST", "PUT", "PATCH"].contains(method) {
            request.httpBody = Data()
        }

        let configuration = URLSessionConfiguration.default
        configuration.httpCookieStorage = storage
        configuration.httpShouldSetCookies = true
        configuration.httpCookieAcceptPolicy = .always
        configuration.timeoutIntervalForRequest = request.timeoutInterval
        configuration.timeoutIntervalForResource = request.timeoutInterval

        let delegate = FoliaHTTPRequestDelegate(
            followRedirects: redirect.lowercased() != "manual",
            maxBytes: maxBytes
        ) { [weak self] data, response, error in
            if let error {
                call.reject(error.localizedDescription, error)
                return
            }
            guard let httpResponse = response as? HTTPURLResponse else {
                call.reject("The server did not return an HTTP response")
                return
            }
            self?.storeResponseCookies(httpResponse, url: url)
            let responseHeaders = self?.headerEntries(httpResponse) ?? []
            let contentType = httpResponse.allHeaderFields.first {
                String(describing: $0.key).lowercased() == "content-type"
            }.map { String(describing: $0.value) }
            let wantsText = responseMode.lowercased() == "text"
                || (responseMode.lowercased() == "auto" && self?.isTextualContentType(contentType) == true)
            let text = wantsText ? String(data: data, encoding: .utf8) : nil
            var result: JSObject = [
                "status": httpResponse.statusCode,
                "headers": responseHeaders,
                "byteLength": data.count
            ]
            if let text {
                result["bodyText"] = text
            } else {
                result["bodyBase64"] = data.base64EncodedString()
            }
            call.resolve(result)
        }
        let session = URLSession(configuration: configuration, delegate: delegate, delegateQueue: nil)
        delegate.session = session
        session.dataTask(with: request).resume()
    }

    private func cookieURL(_ rawValue: String?, domain: String?) -> URL? {
        let value = rawValue?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let candidate = value.isEmpty ? (domain.map { "https://\($0)/" } ?? "") : value
        guard let url = URL(string: candidate), let scheme = url.scheme?.lowercased() else { return nil }
        return scheme == "http" || scheme == "https" ? url : nil
    }

    private func normalizedDomain(_ rawValue: String?) -> String? {
        let value = rawValue?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
        return value.isEmpty ? nil : String(value.drop(while: { $0 == "." }))
    }

    private func domainMatches(_ cookieDomain: String, requested: String) -> Bool {
        let domain = cookieDomain.lowercased().drop(while: { $0 == "." })
        return domain == requested || domain.hasSuffix(".\(requested)") || requested.hasSuffix(".\(domain)")
    }

    private func cookiePayload(_ cookie: HTTPCookie) -> JSObject {
        var result: JSObject = [
            "name": cookie.name,
            "value": cookie.value,
            "domain": cookie.domain,
            "path": cookie.path,
            "secure": cookie.isSecure,
            "httpOnly": cookie.isHTTPOnly
        ]
        if let expires = cookie.expiresDate {
            result["expirationDate"] = expires.timeIntervalSince1970
        }
        return result
    }

    @discardableResult
    private func removeCookies(url: URL, name: String) -> Int {
        let matches = (storage.cookies(for: url) ?? []).filter { $0.name == name }
        for cookie in matches {
            storage.deleteCookie(cookie)
            deleteCookieFromWebView(cookie)
        }
        return matches.count
    }

    private func syncCookieToWebView(_ cookie: HTTPCookie) {
        DispatchQueue.main.async {
            WKWebsiteDataStore.default().httpCookieStore.setCookie(cookie)
        }
    }

    private func deleteCookieFromWebView(_ cookie: HTTPCookie) {
        DispatchQueue.main.async {
            WKWebsiteDataStore.default().httpCookieStore.delete(cookie)
        }
    }

    private func storeResponseCookies(_ response: HTTPURLResponse, url: URL) {
        let fields = response.allHeaderFields.reduce(into: [String: String]()) { result, entry in
            result[String(describing: entry.key)] = String(describing: entry.value)
        }
        for cookie in HTTPCookie.cookies(withResponseHeaderFields: fields, for: url) {
            storage.setCookie(cookie)
            syncCookieToWebView(cookie)
        }
    }

    private func headerEntries(_ response: HTTPURLResponse) -> [JSObject] {
        var entries: [JSObject] = []
        for (rawName, rawValue) in response.allHeaderFields {
            let name = String(describing: rawName)
            let value = String(describing: rawValue)
            let values = name.lowercased() == "set-cookie" ? splitSetCookieHeader(value) : [value]
            for item in values {
                entries.append(["name": name, "value": item])
            }
        }
        return entries
    }

    /** Expires 日期里的逗号后面没有等号；真正的 Cookie 分隔逗号后跟着 name=value。 */
    private func splitSetCookieHeader(_ value: String) -> [String] {
        var result: [String] = []
        var start = value.startIndex
        var cursor = value.startIndex
        while let comma = value[cursor...].firstIndex(of: ",") {
            let next = value.index(after: comma)
            guard next < value.endIndex else { break }
            let remainder = value[next...]
            let segmentEnd = remainder.firstIndex(of: ";") ?? remainder.firstIndex(of: ",") ?? remainder.endIndex
            let looksLikeCookie = remainder[..<segmentEnd].contains("=")
            if looksLikeCookie {
                result.append(String(value[start..<comma]).trimmingCharacters(in: .whitespacesAndNewlines))
                start = next
                cursor = next
            } else {
                cursor = next
            }
        }
        result.append(String(value[start...]).trimmingCharacters(in: .whitespacesAndNewlines))
        return result.filter { !$0.isEmpty }
    }

    private func isTextualContentType(_ contentType: String?) -> Bool {
        guard let contentType, !contentType.isEmpty else { return false }
        let lower = contentType.lowercased()
        return lower.hasPrefix("text/")
            || lower.hasPrefix("application/json")
            || lower.hasPrefix("application/xml")
            || lower.hasPrefix("application/javascript")
            || lower.hasPrefix("application/x-www-form-urlencoded")
            || lower.contains("+json")
            || lower.contains("+xml")
    }
}
