// Draws the app icon and writes an .iconset, using only system frameworks.
//
// THE MARK IS ß — the Eszett.
//
// It is the one letter used by no other living language, so it reads as
// "German" at a glance even to someone who has never studied the language.
// That is the whole job of an icon in a Dock: say what the thing is before the
// label is read.
//
// An earlier version used the app's three gender shapes (square, circle,
// triangle in der/die/das hues). That was wrong, and the reason is worth
// keeping: it only meant something to someone who already knew the app's
// internal colour convention. An icon has to work on a stranger, and to a
// stranger it was three random shapes.
//
// Scale is the constraint. At 16pt in a Dock or a Finder list, detail is noise,
// so this is one glyph, one colour, high contrast, and nothing else.
import AppKit
import CoreText

let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "icon.iconset"
try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)

// The app's own palette (tailwind.config.js).
let top    = NSColor(srgbRed: 0x1a/255, green: 0x20/255, blue: 0x27/255, alpha: 1)
let bottom = NSColor(srgbRed: 0x0b/255, green: 0x0d/255, blue: 0x10/255, alpha: 1)
let edge   = NSColor(srgbRed: 0x39/255, green: 0x42/255, blue: 0x4d/255, alpha: 1)
let glyph  = NSColor(srgbRed: 0xf4/255, green: 0xf6/255, blue: 0xf8/255, alpha: 1)

/// The ß is drawn large and optically centred. Its own bounding box is used
/// rather than the font's line metrics: ascender/descender padding differs per
/// family, and centring on those leaves the glyph visibly high in the tile.
func bestFont(ofSize size: CGFloat) -> NSFont {
    // Not every system carries every face, so fall back rather than crash.
    for name in ["Helvetica Neue Bold", "HelveticaNeue-Bold", "Arial Bold", "Arial-BoldMT"] {
        if let font = NSFont(name: name, size: size) { return font }
    }
    return NSFont.systemFont(ofSize: size, weight: .bold)
}

func draw(_ px: Int) -> Data {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px,
        bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
        colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    let s = CGFloat(px)

    // macOS rounded-rect tile, inset the way a system icon is.
    let inset = s * 0.055
    let body = NSRect(x: inset, y: inset, width: s - inset * 2, height: s - inset * 2)
    let tile = NSBezierPath(roundedRect: body, xRadius: s * 0.2234, yRadius: s * 0.2234)

    // A flat fill looks dead next to real app icons; this is a very shallow
    // top-to-bottom lift, not a glossy gradient.
    tile.addClip()
    NSGradient(starting: top, ending: bottom)?.draw(in: body, angle: -90)
    NSGraphicsContext.restoreGraphicsState()

    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    edge.setStroke()
    tile.lineWidth = max(1, s * 0.005)
    tile.stroke()

    // --- the glyph -----------------------------------------------------------
    let font = bestFont(ofSize: s * 0.62)
    let attrs: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: glyph]
    let text = NSAttributedString(string: "ß", attributes: attrs)

    // Measure the INK, not the line box. CTLineGetBoundsWithOptions with
    // .useGlyphPathBounds returns the tight outline box; the font's own line
    // metrics carry ascender/descender padding that differs per family and
    // would leave the glyph visibly high in the tile.
    let line = CTLineCreateWithAttributedString(text)
    let ink = CTLineGetBoundsWithOptions(line, .useGlyphPathBounds)
    guard let ctx = NSGraphicsContext.current?.cgContext else { fatalError("no context") }
    ctx.textPosition = CGPoint(x: (s - ink.width) / 2 - ink.minX,
                               y: (s - ink.height) / 2 - ink.minY)
    CTLineDraw(line, ctx)

    NSGraphicsContext.restoreGraphicsState()
    return rep.representation(using: .png, properties: [:])!
}

// The sizes iconutil demands. The directory must end in .iconset.
for (px, name) in [(16, "16x16"), (32, "16x16@2x"), (32, "32x32"), (64, "32x32@2x"),
                   (128, "128x128"), (256, "128x128@2x"), (256, "256x256"),
                   (512, "256x256@2x"), (512, "512x512"), (1024, "512x512@2x")] {
    try! draw(px).write(to: URL(fileURLWithPath: "\(out)/icon_\(name).png"))
}
print("wrote \(out)")
