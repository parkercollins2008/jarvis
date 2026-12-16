import AppKit

// Draws the arc-reactor app icon as a 1024x1024 PNG.
// Usage: swift icon.swift out.png [--fullbleed]
// --fullbleed is for the iPhone home screen: iOS rounds the corners itself, so the dark
// background fills the whole square (no inset or rounded corners) and the reactor is drawn
// larger so it fills the icon.
let size: CGFloat = 1024
let args = CommandLine.arguments.dropFirst()
let out = args.first(where: { !$0.hasPrefix("--") }) ?? "icon.png"
let fullBleed = args.contains("--fullbleed")
let reactorScale: CGFloat = fullBleed ? 1.2 : 1
let image = NSImage(size: NSSize(width: size, height: size))
image.lockFocus()
let ctx = NSGraphicsContext.current!.cgContext
let c = CGPoint(x: size / 2, y: size / 2)
let cyan = NSColor(red: 0.43, green: 0.71, blue: 0.88, alpha: 1) // arc-reactor blue

// Dark rounded-square background with a soft glow.
let bg = fullBleed
    ? NSBezierPath(rect: NSRect(x: 0, y: 0, width: size, height: size))
    : NSBezierPath(roundedRect: NSRect(x: 40, y: 40, width: size - 80, height: size - 80), xRadius: 200, yRadius: 200)
NSColor(red: 0.047, green: 0.055, blue: 0.067, alpha: 1).setFill()
bg.fill()
let glow = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: [cyan.withAlphaComponent(0.2).cgColor, cyan.withAlphaComponent(0).cgColor] as CFArray, locations: [0, 1])!
ctx.saveGState()
bg.addClip()
ctx.drawRadialGradient(glow, startCenter: c, startRadius: 0, endCenter: c, endRadius: 420 * reactorScale, options: [])
ctx.restoreGState()

// Scale the reactor around the centre (larger for the full-bleed phone icon).
ctx.translateBy(x: c.x, y: c.y)
ctx.scaleBy(x: reactorScale, y: reactorScale)
ctx.translateBy(x: -c.x, y: -c.y)

func ring(_ r: CGFloat, width: CGFloat, alpha: CGFloat = 1, dash: [CGFloat]? = nil) {
    ctx.setStrokeColor(cyan.withAlphaComponent(alpha).cgColor)
    ctx.setLineWidth(width)
    if let dash { ctx.setLineDash(phase: 0, lengths: dash) } else { ctx.setLineDash(phase: 0, lengths: []) }
    ctx.addArc(center: c, radius: r, startAngle: 0, endAngle: .pi * 2, clockwise: false)
    ctx.strokePath()
}

// Outer tick ring.
for i in 0..<60 {
    let a = CGFloat(i) / 60 * .pi * 2
    let long = i % 5 == 0
    let r1: CGFloat = 400, r2: CGFloat = long ? 360 : 380
    ctx.setStrokeColor(cyan.withAlphaComponent(long ? 1 : 0.5).cgColor)
    ctx.setLineWidth(long ? 10 : 5)
    ctx.move(to: CGPoint(x: c.x + cos(a) * r1, y: c.y + sin(a) * r1))
    ctx.addLine(to: CGPoint(x: c.x + cos(a) * r2, y: c.y + sin(a) * r2))
    ctx.strokePath()
}
// Segmented arc ring.
ctx.setShadow(offset: .zero, blur: 14, color: cyan.withAlphaComponent(0.6).cgColor)
for i in 0..<3 {
    let start = CGFloat(i) * (.pi * 2 / 3) + 0.2
    ctx.setStrokeColor(cyan.cgColor)
    ctx.setLineWidth(20)
    ctx.addArc(center: c, radius: 310, startAngle: start, endAngle: start + 1.6, clockwise: false)
    ctx.strokePath()
}
ring(230, width: 8, alpha: 0.8, dash: [10, 22])
ring(170, width: 14)
// Glowing core.
let core = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: [NSColor.white.cgColor, NSColor(red: 0.80, green: 0.91, blue: 0.97, alpha: 1).cgColor, cyan.cgColor, cyan.withAlphaComponent(0).cgColor] as CFArray, locations: [0, 0.3, 0.65, 1])!
ctx.setShadow(offset: .zero, blur: 40, color: cyan.withAlphaComponent(0.75).cgColor)
ctx.drawRadialGradient(core, startCenter: c, startRadius: 0, endCenter: c, endRadius: 150, options: [])
image.unlockFocus()

let rep = NSBitmapImageRep(data: image.tiffRepresentation!)!
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
