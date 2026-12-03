// Draws the app icon and writes an .icns, using only system frameworks.
//
// The mark is the app's own iconography: the three gender shapes (■ ● ▲) in the
// der/die/das hues from tailwind.config.js. That convention is the one piece of
// colour the app spends anywhere, so the icon is the product rather than a
// decoration — and it stays legible at 16px because the shapes differ, not just
// the hues.
import AppKit

let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "icon.iconset"
try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)

let bg   = NSColor(srgbRed: 0x0b/255, green: 0x0d/255, blue: 0x10/255, alpha: 1)
let edge = NSColor(srgbRed: 0x2a/255, green: 0x31/255, blue: 0x3a/255, alpha: 1)
let der  = NSColor(srgbRed: 0x60/255, green: 0xa5/255, blue: 0xfa/255, alpha: 1)
let die  = NSColor(srgbRed: 0xf8/255, green: 0x71/255, blue: 0x71/255, alpha: 1)
let das  = NSColor(srgbRed: 0x4a/255, green: 0xde/255, blue: 0x80/255, alpha: 1)

func draw(_ px: Int) -> Data {
  let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px,
    bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
    colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
  let s = CGFloat(px)

  // macOS rounded-rect mask, inset like a system icon.
  let inset = s * 0.055
  let body = NSRect(x: inset, y: inset, width: s - inset*2, height: s - inset*2)
  let path = NSBezierPath(roundedRect: body, xRadius: s * 0.2234, yRadius: s * 0.2234)
  bg.setFill(); path.fill()
  edge.setStroke(); path.lineWidth = max(1, s * 0.006); path.stroke()

  // Three shapes on a diagonal: square, circle, triangle.
  let u = s * 0.165            // shape size
  let cx = s * 0.5, cy = s * 0.5
  let step = s * 0.175

  func centred(_ x: CGFloat, _ y: CGFloat) -> NSRect {
    NSRect(x: x - u/2, y: y - u/2, width: u, height: u)
  }

  der.setFill()
  NSBezierPath(roundedRect: centred(cx - step, cy + step), xRadius: u*0.14, yRadius: u*0.14).fill()

  die.setFill()
  NSBezierPath(ovalIn: centred(cx, cy)).fill()

  das.setFill()
  let t = centred(cx + step, cy - step)
  let tri = NSBezierPath()
  tri.move(to: NSPoint(x: t.midX, y: t.maxY))
  tri.line(to: NSPoint(x: t.minX, y: t.minY))
  tri.line(to: NSPoint(x: t.maxX, y: t.minY))
  tri.close()
  tri.fill()

  NSGraphicsContext.restoreGraphicsState()
  return rep.representation(using: .png, properties: [:])!
}

// The sizes iconutil demands.
for (px, name) in [(16,"16x16"),(32,"16x16@2x"),(32,"32x32"),(64,"32x32@2x"),
                   (128,"128x128"),(256,"128x128@2x"),(256,"256x256"),
                   (512,"256x256@2x"),(512,"512x512"),(1024,"512x512@2x")] {
  try! draw(px).write(to: URL(fileURLToPath: "\(out)/icon_\(name).png"))
}
print("wrote \(out)")

extension URL { init(fileURLToPath p: String) { self.init(fileURLWithPath: p) } }
