import AppKit
import Carbon
import UserNotifications

// Jarvis Helper: runs hidden at login (local.jarvis.helper-agent LaunchAgent).
// - Option-Command-J from anywhere opens the Jarvis app and starts listening.
// - Shows Jarvis's reminders (due tasks, weekly review) as Mac notifications;
//   clicking one opens the Jarvis app.
// It keeps the bundle id local.jarvis.launcher so the notification permission
// already granted to it still applies.

let nudgesURL = URL(string: "http://127.0.0.1:3300/api/nudges")!

// Diagnostics for permission problems: ~/voice-assistant/logs/launcher.log
func debugLog(_ message: String) {
    let path = NSString(string: "~/voice-assistant/logs/launcher.log").expandingTildeInPath
    let line = "\(ISO8601DateFormatter().string(from: Date())) \(message)\n"
    if let handle = FileHandle(forWritingAtPath: path) {
        handle.seekToEndOfFile()
        handle.write(line.data(using: .utf8)!)
        handle.closeFile()
    } else {
        FileManager.default.createFile(atPath: path, contents: line.data(using: .utf8))
    }
}

/// Opens (or brings forward) the Jarvis app via its jarvis:// link.
func openJarvis(listen: Bool) {
    NSWorkspace.shared.open(URL(string: listen ? "jarvis://listen" : "jarvis://open")!)
}

// ---------- global hotkey ----------

func registerHotkey() {
    var eventType = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
    InstallEventHandler(GetApplicationEventTarget(), { _, _, _ in
        openJarvis(listen: true)
        return noErr
    }, 1, &eventType, nil, nil)
    var ref: EventHotKeyRef?
    let id = EventHotKeyID(signature: OSType(0x4A52_5653), id: 1) // "JRVS"
    let status = RegisterEventHotKey(UInt32(kVK_ANSI_J), UInt32(optionKey | cmdKey), id, GetApplicationEventTarget(), 0, &ref)
    if status != noErr { debugLog("Couldn't register Option-Command-J (status \(status)); another app may be using it.") }
}

// ---------- notifications ----------
// Polls the server for reminders once a minute.

func pollNudges() {
    var req = URLRequest(url: nudgesURL)
    req.timeoutInterval = 5
    URLSession.shared.dataTask(with: req) { data, _, _ in
        guard let data,
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let nudges = json["nudges"] as? [[String: Any]] else { return }
        for n in nudges {
            let content = UNMutableNotificationContent()
            content.title = n["title"] as? String ?? "Jarvis"
            content.body = n["body"] as? String ?? ""
            content.sound = .default
            UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil))
        }
    }.resume()
}

final class AppDelegate: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
    func applicationDidFinishLaunching(_ notification: Notification) {
        registerHotkey()
        let center = UNUserNotificationCenter.current()
        center.delegate = self
        center.requestAuthorization(options: [.alert, .sound]) { granted, error in
            center.getNotificationSettings { settings in
                debugLog("notifications: granted=\(granted) status=\(settings.authorizationStatus.rawValue) error=\(error.map { "\($0)" } ?? "none")")
            }
        }
        Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { _ in pollNudges() }
        pollNudges()
    }

    // Show reminders even while this helper is "active".
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .sound])
    }

    // Clicking a reminder opens Jarvis.
    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler completionHandler: @escaping () -> Void) {
        openJarvis(listen: false)
        completionHandler()
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
