import AppKit
import WebKit

// Jarvis: a native Mac app window around the local server (http://localhost:3300).
// The server runs at login via the local.jarvis.server LaunchAgent; if it isn't
// answering, the app starts it. Speech recognition runs inside the window (WebKit),
// so the app asks for Microphone and Speech Recognition access the first time.

let pageURL = URL(string: "http://localhost:3300/")!
let probeURL = URL(string: "http://127.0.0.1:3300/api/config")!
let agentLabel = "local.jarvis.server"

// Diagnostics: ~/voice-assistant/logs/app.log
func appLog(_ message: String) {
    let path = NSString(string: "~/voice-assistant/logs/app.log").expandingTildeInPath
    let line = "\(ISO8601DateFormatter().string(from: Date())) \(message)\n"
    if let handle = FileHandle(forWritingAtPath: path) {
        handle.seekToEndOfFile()
        handle.write(line.data(using: .utf8)!)
        handle.closeFile()
    } else {
        FileManager.default.createFile(atPath: path, contents: line.data(using: .utf8))
    }
}

func serverAnswers() -> Bool {
    var req = URLRequest(url: probeURL)
    req.timeoutInterval = 1.5
    let done = DispatchSemaphore(value: 0)
    var ok = false
    URLSession.shared.dataTask(with: req) { _, resp, _ in
        ok = (resp as? HTTPURLResponse)?.statusCode == 200
        done.signal()
    }.resume()
    done.wait()
    return ok
}

func ensureServer() -> Bool {
    if serverAnswers() { return true }
    let p = Process()
    p.executableURL = URL(fileURLWithPath: "/bin/launchctl")
    p.arguments = ["kickstart", "gui/\(getuid())/\(agentLabel)"]
    try? p.run()
    p.waitUntilExit()
    for _ in 0..<40 {
        if serverAnswers() { return true }
        Thread.sleep(forTimeInterval: 0.5)
    }
    return false
}

let waitingHTML = """
<html><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0c0e11;
color:#8b9198;font:500 13px -apple-system,sans-serif;letter-spacing:.2em">JARVIS — STARTING</body></html>
"""

final class WindowController: NSWindowController, WKNavigationDelegate, WKUIDelegate {
    let webView: WKWebView

    init() {
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()
        // Jarvis speaks replies as they stream in, without a click per sentence.
        cfg.mediaTypesRequiringUserActionForPlayback = []
        webView = WKWebView(frame: .zero, configuration: cfg)

        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1100, height: 820),
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.title = "Jarvis"
        window.titlebarAppearsTransparent = true
        window.backgroundColor = NSColor(red: 0.047, green: 0.055, blue: 0.067, alpha: 1)
        window.setFrameAutosaveName("JarvisMain")
        window.minSize = NSSize(width: 420, height: 560)
        window.contentView = webView
        if !window.setFrameUsingName("JarvisMain") { window.center() }
        super.init(window: window)

        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.setValue(false, forKey: "drawsBackground")
        // Tell the page when the window is full screen (or zoomed to fill the screen), so it
        // shows the app dashboard; guessing from sizes inside the page is unreliable here.
        for name in [NSWindow.didEnterFullScreenNotification, NSWindow.didExitFullScreenNotification, NSWindow.didResizeNotification] {
            NotificationCenter.default.addObserver(forName: name, object: window, queue: .main) { [weak self] note in
                // Remember full screen, so Jarvis reopens the way he was left (quitting while
                // full screen doesn't send an exit notification, so the flag survives a quit).
                if note.name == NSWindow.didEnterFullScreenNotification { UserDefaults.standard.set(true, forKey: "JarvisFullScreen") }
                if note.name == NSWindow.didExitFullScreenNotification { UserDefaults.standard.set(false, forKey: "JarvisFullScreen") }
                self?.sendFullscreen()
            }
        }
        load()
        if UserDefaults.standard.bool(forKey: "JarvisFullScreen") {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
                if !window.styleMask.contains(.fullScreen) { window.toggleFullScreen(nil) }
            }
        }
    }

    var lastFullscreen: Bool?
    func sendFullscreen() {
        guard let window = window, webView.url?.host == "localhost" else { return }
        let on = window.styleMask.contains(.fullScreen) || window.isZoomed
        webView.evaluateJavaScript("window.jarvisSetFullscreen && window.jarvisSetFullscreen(\(on))")
        if on != lastFullscreen {
            lastFullscreen = on
            appLog("full screen: \(on) (window \(Int(window.frame.width))x\(Int(window.frame.height)))")
            // A moment later, note whether the page's dashboard came up (and with what).
            DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
                self.webView.evaluateJavaScript("[document.body.classList.contains('fullscreen') ? 'dashboard on' : 'dashboard off', document.getElementById('g-hero')?.textContent || 'no data yet'].join(' · ')") { r, _ in
                    appLog("page: \(r ?? "?")")
                }
            }
        }
    }

    required init?(coder: NSCoder) { fatalError() }

    func load() {
        webView.loadHTMLString(waitingHTML, baseURL: nil)
        DispatchQueue.global().async {
            let ok = ensureServer()
            DispatchQueue.main.async {
                if ok {
                    self.webView.load(URLRequest(url: pageURL))
                } else {
                    let alert = NSAlert()
                    alert.messageText = "Jarvis couldn't start"
                    alert.informativeText = "The server didn't respond on port 3300. See ~/voice-assistant/logs/service.log."
                    alert.runModal()
                }
            }
        }
    }

    // From the ⌥⌘J helper: start listening in the open page (keeping the conversation on
    // screen), or load the page in listening mode if it isn't up yet.
    var listenWhenLoaded = false
    func listen() {
        if webView.url?.host == "localhost" {
            webView.evaluateJavaScript("window.jarvisWake && window.jarvisWake()")
        } else {
            listenWhenLoaded = true
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView.url?.host == "localhost" {
            webView.evaluateJavaScript("[document.title, typeof window.webkitSpeechRecognition, typeof window.jarvisWake].join(' | ')") { r, _ in
                appLog("page loaded: \(r ?? "?")")
            }
            lastFullscreen = nil
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.sendFullscreen() }
        }
        if listenWhenLoaded, webView.url?.host == "localhost" {
            listenWhenLoaded = false
            webView.evaluateJavaScript("setTimeout(() => window.jarvisWake && window.jarvisWake(), 1800)")
        }
    }

    // Grant the page microphone access (macOS still asks you the first time).
    @available(macOS 12.0, *)
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo,
                 type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(origin.host == "localhost" || origin.host == "127.0.0.1" ? .grant : .deny)
    }

    // Links to other sites open in the default browser; Jarvis stays in this window.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let url = action.request.url, let host = url.host, host != "localhost", host != "127.0.0.1", url.scheme?.hasPrefix("http") == true {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    // window.alert / window.confirm (the memory buttons ask before spending).
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.runModal()
        completionHandler()
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        completionHandler(alert.runModal() == .alertFirstButtonReturn)
    }

    // <input type="file"> (Import Claude.ai export).
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = false
        panel.begin { completionHandler($0 == .OK ? panel.urls : nil) }
    }

    @objc func reload() { load() }
    @objc func openInSafari() {
        NSWorkspace.shared.open([pageURL], withApplicationAt: URL(fileURLWithPath: "/Applications/Safari.app"), configuration: NSWorkspace.OpenConfiguration())
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    var controller: WindowController!

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMenu()
        controller = WindowController()
        controller.showWindow(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    // Clicking the Dock icon brings the window back.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        controller.showWindow(nil)
        return true
    }

    // The ⌥⌘J helper opens jarvis URLs, e.g. jarvis://listen.
    func application(_ application: NSApplication, open urls: [URL]) {
        controller.showWindow(nil)
        NSApp.activate(ignoringOtherApps: true)
        if urls.contains(where: { $0.host == "listen" }) { controller.listen() }
    }

    func buildMenu() {
        let main = NSMenu()
        let appItem = NSMenuItem()
        main.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "About Jarvis", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Hide Jarvis", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Quit Jarvis", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu

        let editItem = NSMenuItem()
        main.addItem(editItem)
        let edit = NSMenu(title: "Edit")
        edit.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        edit.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
        edit.addItem(.separator())
        edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = edit

        let viewItem = NSMenuItem()
        main.addItem(viewItem)
        let view = NSMenu(title: "View")
        let reload = NSMenuItem(title: "Reload", action: #selector(WindowController.reload), keyEquivalent: "r")
        reload.target = nil
        view.addItem(reload)
        view.addItem(withTitle: "Open in Safari", action: #selector(WindowController.openInSafari), keyEquivalent: "")
        view.addItem(withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f").keyEquivalentModifierMask = [.command, .control]
        viewItem.submenu = view

        let windowItem = NSMenuItem()
        main.addItem(windowItem)
        let windowMenu = NSMenu(title: "Window")
        windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windowItem.submenu = windowMenu
        NSApp.windowsMenu = windowMenu
        NSApp.mainMenu = main
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
