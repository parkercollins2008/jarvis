// Prints calendar events as JSON, read-only, using EventKit (includes recurring events
// and every account added to macOS Calendar). Usage: jarvis-calendar <days> <startOffsetDays>
import EventKit
import Foundation

func fail(_ message: String, code: Int32) -> Never {
    let data = try! JSONSerialization.data(withJSONObject: ["error": message])
    FileHandle.standardOutput.write(data)
    exit(code)
}

let args = CommandLine.arguments
let days = max(1, min(31, args.count > 1 ? Int(args[1]) ?? 1 : 1))
let offset = max(-31, min(365, args.count > 2 ? Int(args[2]) ?? 0 : 0))

let store = EKEventStore()
let done = DispatchSemaphore(value: 0)
var granted = false
if #available(macOS 14.0, *) {
    store.requestFullAccessToEvents { ok, _ in granted = ok; done.signal() }
} else {
    store.requestAccess(to: .event) { ok, _ in granted = ok; done.signal() }
}
done.wait()
if !granted {
    fail("Calendar access was denied. Allow it in System Settings > Privacy & Security > Calendars.", code: 2)
}

let cal = Calendar.current
let start = cal.date(byAdding: .day, value: offset, to: cal.startOfDay(for: Date()))!
let end = cal.date(byAdding: .day, value: days, to: start)!
let events = store.events(matching: store.predicateForEvents(withStart: start, end: end, calendars: nil))
    .sorted { $0.startDate < $1.startDate }

let iso = ISO8601DateFormatter()
iso.timeZone = TimeZone.current
iso.formatOptions = [.withInternetDateTime]

let out: [[String: Any]] = events.map { e in
    [
        "title": e.title ?? "(no title)",
        "start": iso.string(from: e.startDate),
        "end": iso.string(from: e.endDate),
        "allDay": e.isAllDay,
        "calendar": e.calendar?.title ?? "",
        "location": e.location ?? "",
    ]
}
FileHandle.standardOutput.write(try! JSONSerialization.data(withJSONObject: out))
