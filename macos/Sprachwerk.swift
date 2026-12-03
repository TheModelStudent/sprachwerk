//
//  Sprachwerk — the macOS wrapper.
//
//  A native window around the same web app, so it lives in the Dock and opens
//  without a browser. It adds no features and removes none: the bundle inside
//  is exactly what `npm run build` produces.
//
//  WHY A CUSTOM URL SCHEME, AND WHY IT MUST NEVER CHANGE
//  -----------------------------------------------------
//  The obvious approach — `loadFileURL` — does not work, because WebKit gives
//  `file://` an opaque origin and IndexedDB is unavailable on one. Everything
//  the learner owns lives in IndexedDB, so that is fatal.
//
//  A scheme registered with `setURLSchemeHandler` gets a real, stable origin
//  (`sprachwerk://app`), and measurement confirms it is also a secure context,
//  which is what keeps `crypto.subtle` and the media APIs available.
//
//  The consequence is the single most important line in this file:
//
//      THE SCHEME AND HOST ARE THE DATABASE KEY.
//
//  IndexedDB is partitioned by origin. Change `Scheme.name` or `Scheme.host`
//  and every card, every review, every recording and every piece of writing
//  becomes unreachable — not deleted, but orphaned under an origin nothing
//  loads any more. Same for CFBundleIdentifier, which decides the container the
//  origin lives in. These are permanent. Treat them as a file format.
//
//  WHAT THE DELEGATES ARE FOR
//  --------------------------
//  A bare WKWebView silently drops things a browser does for free. Each
//  delegate below restores exactly one of them, and each one is load-bearing:
//
//    - open panel      → `<input type="file">`, the only path for IMPORT
//    - download        → `<a download>`, the only path for EXPORT
//    - JS panels       → `window.confirm` before a destructive import
//    - media capture   → the microphone, for shadowing and Speak-a-Minute
//    - the Edit menu   → Cmd-V, without which the Reader cannot be pasted into
//
//  Drop any one of them and a feature disappears with no error message.
//
import AppKit
import WebKit
import UniformTypeIdentifiers

// MARK: - Identity (permanent — see the note above)

enum Scheme {
    static let name = "sprachwerk"
    static let host = "app"
    static var start: URL { URL(string: "\(name)://\(host)/index.html")! }
}

// MARK: - Serving the bundled build

/// Serves `Resources/web` over the custom scheme.
///
/// WKWebView raises an Objective-C exception — which Swift cannot catch — if a
/// task is completed after it has been stopped, so every task is tracked and
/// checked. That is not defensive padding: it happens routinely whenever a
/// navigation is replaced while chunks are still loading.
final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    private let root: URL
    private var live = Set<ObjectIdentifier>()
    private let lock = NSLock()

    init(root: URL) {
        self.root = root.standardizedFileURL
        super.init()
    }

    private func isLive(_ task: WKURLSchemeTask) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return live.contains(ObjectIdentifier(task))
    }

    private static let types: [String: String] = [
        "html": "text/html; charset=utf-8",
        "js":   "text/javascript; charset=utf-8",   // modules are strict about this
        "mjs":  "text/javascript; charset=utf-8",
        "css":  "text/css; charset=utf-8",
        "json": "application/json; charset=utf-8",
        "svg":  "image/svg+xml",
        "png":  "image/png",
        "jpg":  "image/jpeg",
        "jpeg": "image/jpeg",
        "webp": "image/webp",
        "ico":  "image/x-icon",
        "woff": "font/woff",
        "woff2": "font/woff2",
        "ttf":  "font/ttf",
        "map":  "application/json; charset=utf-8",
        "txt":  "text/plain; charset=utf-8",
        "webmanifest": "application/manifest+json",
    ]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        lock.lock(); live.insert(ObjectIdentifier(task)); lock.unlock()

        guard let url = task.request.url else { return finish(task, error: URLError(.badURL)) }

        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }

        // Resolve inside the web root and refuse anything that escapes it.
        let candidate = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
        guard candidate.path == root.path || candidate.path.hasPrefix(root.path + "/") else {
            return finish(task, error: URLError(.noPermissionsToReadFile))
        }

        var target = candidate
        if !FileManager.default.fileExists(atPath: target.path) {
            // HashRouter keeps routing in the fragment, so a miss is a genuine
            // missing asset rather than a deep link — except for the document
            // itself, which is served for any extensionless request.
            if target.pathExtension.isEmpty {
                target = root.appendingPathComponent("index.html")
            } else {
                return finish(task, error: URLError(.fileDoesNotExist))
            }
        }

        guard let data = try? Data(contentsOf: target) else {
            return finish(task, error: URLError(.cannotOpenFile))
        }

        let mime = Self.types[target.pathExtension.lowercased()] ?? "application/octet-stream"
        let response = HTTPURLResponse(
            url: url,
            statusCode: 200,
            httpVersion: "HTTP/1.1",
            headerFields: [
                "Content-Type": mime,
                "Content-Length": String(data.count),
                // Everything is local; nothing may reach the network. This is the
                // app's "no network at runtime" rule, enforced by the container
                // rather than trusted to the code inside it.
                // A scheme source must be bare — `'sprachwerk:'` in quotes is not a
                // valid CSP source and the whole directive is dropped. Here every
                // asset is same-origin anyway, so 'self' carries it; the point of
                // the policy is that nothing may reach OUT, which is what makes
                // "no network at runtime" a property of the container rather than
                // a promise made by the code inside it.
                "Content-Security-Policy":
                    "default-src 'self'; " +
                    "script-src 'self' 'unsafe-inline'; " +
                    "style-src 'self' 'unsafe-inline'; " +
                    "img-src 'self' data: blob:; " +
                    "media-src 'self' data: blob:; " +
                    "font-src 'self' data:; " +
                    "connect-src 'self' data: blob:;",
            ]
        )!

        guard isLive(task) else { return }
        task.didReceive(response)
        guard isLive(task) else { return }
        task.didReceive(data)
        guard isLive(task) else { return }
        task.didFinish()
        forget(task)
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) { forget(task) }

    private func forget(_ task: WKURLSchemeTask) {
        lock.lock(); live.remove(ObjectIdentifier(task)); lock.unlock()
    }

    private func finish(_ task: WKURLSchemeTask, error: Error) {
        guard isLive(task) else { return }
        task.didFailWithError(error)
        forget(task)
    }
}

// MARK: - The application

final class Controller: NSObject, NSApplicationDelegate, WKNavigationDelegate,
                        WKUIDelegate, WKDownloadDelegate {

    private var window: NSWindow!
    private var web: WKWebView!
    private let probing = CommandLine.arguments.contains("--probe")
                       || CommandLine.arguments.contains("--probe-export")
                       || CommandLine.arguments.contains("--probe-mic")
                       || CommandLine.arguments.contains("--probe-shot")
    private let probingExport = CommandLine.arguments.contains("--probe-export")
    private let probingMic = CommandLine.arguments.contains("--probe-mic")
    private let probingShot = CommandLine.arguments.contains("--probe-shot")
    private var probeDestination: URL?

    // MARK: Launch

    func applicationDidFinishLaunching(_ note: Notification) {
        NSApp.appearance = NSAppearance(named: .darkAqua)   // the app is dark-only

        let webRoot = Bundle.main.resourceURL!.appendingPathComponent("web")

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundleSchemeHandler(root: webRoot), forURLScheme: Scheme.name)
        config.websiteDataStore = .default()                 // persistent, not ephemeral
        config.defaultWebpagePreferences.allowsContentJavaScript = true

        web = WKWebView(frame: NSRect(x: 0, y: 0, width: 1180, height: 820), configuration: config)
        // Collect page errors from before any of our own code runs, so the probe
        // can report a boot failure instead of just an empty screen.
        let catcher = WKUserScript(
            source: "window.__probeErrors=[];window.__cspViolations=[];"
                  + "addEventListener('error',e=>__probeErrors.push(String(e.message)+' @'+(e.filename||'')+':'+(e.lineno||0)));"
                  + "addEventListener('unhandledrejection',e=>__probeErrors.push('rejection: '+String(e.reason)));"
                  // A blocked request does NOT raise an error event, so without
                  // this a broken CSP reads as a clean run.
                  + "addEventListener('securitypolicyviolation',e=>__cspViolations.push(e.violatedDirective+' <- '+e.blockedURI));",
            injectionTime: .atDocumentStart, forMainFrameOnly: true)
        config.userContentController.addUserScript(catcher)

        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = false      // the app owns its own history
        web.setValue(false, forKey: "drawsBackground")       // no white flash before first paint

        // Web Inspector, for when content needs debugging in place.
        config.preferences.setValue(true, forKey: "developerExtrasEnabled")

        window = NSWindow(
            contentRect: web.frame,
            // A plain title bar, deliberately. `.fullSizeContentView` with a
            // transparent titlebar would run the web content up under the
            // traffic lights — and the app's own nav row lives in exactly those
            // top pixels, where it would be both overdrawn and un-clickable,
            // because that strip drags the window.
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "Sprachwerk"
        window.backgroundColor = NSColor(srgbRed: 0x0b/255, green: 0x0d/255, blue: 0x10/255, alpha: 1)
        window.contentView = web
        window.setFrameAutosaveName("SprachwerkMain")
        window.minSize = NSSize(width: 720, height: 560)

        buildMenu()

        if probing && !probingMic && !probingShot {
            NSApp.setActivationPolicy(.accessory)
        } else {
            // The microphone probe must be a visible, foreground app: macOS shows
            // its permission dialog to the active application and to nothing else,
            // so a background probe simply waits forever.
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
        }

        web.load(URLRequest(url: Scheme.start))
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { true }

    // MARK: Menu
    //
    // Without this the app has no Edit menu, which means no Cmd-V — and the
    // Reader's paste-import is then unreachable. Cmd-K is deliberately left
    // unbound so it reaches the web app's command palette.

    private func buildMenu() {
        let main = NSMenu()

        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "About Sprachwerk", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Hide Sprachwerk", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let hideOthers = appMenu.addItem(withTitle: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        appMenu.addItem(withTitle: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Quit Sprachwerk", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        main.addItem(appItem)

        let editItem = NSMenuItem()
        let edit = NSMenu(title: "Edit")
        edit.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        let redo = edit.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "z")
        redo.keyEquivalentModifierMask = [.command, .shift]
        edit.addItem(.separator())
        edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = edit
        main.addItem(editItem)

        let viewItem = NSMenuItem()
        let view = NSMenu(title: "View")
        view.addItem(withTitle: "Reload", action: #selector(reload), keyEquivalent: "r")
        let full = view.addItem(withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        full.keyEquivalentModifierMask = [.command, .control]
        viewItem.submenu = view
        main.addItem(viewItem)

        let windowItem = NSMenuItem()
        let windowMenu = NSMenu(title: "Window")
        windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        windowItem.submenu = windowMenu
        main.addItem(windowItem)
        NSApp.windowsMenu = windowMenu

        NSApp.mainMenu = main
    }

    @objc private func reload() { web.reload() }

    // MARK: Navigation

    func webView(_ webView: WKWebView,
                 decidePolicyFor action: WKNavigationAction,
                 preferences: WKWebpagePreferences,
                 decisionHandler: @escaping (WKNavigationActionPolicy, WKWebpagePreferences) -> Void) {

        // `<a download>` — this is how EXPORT leaves the app.
        if action.shouldPerformDownload {
            return decisionHandler(.download, preferences)
        }

        guard let url = action.request.url else {
            return decisionHandler(.allow, preferences)
        }

        // Anything that is not the bundle is, by definition, the network. The app
        // never makes such a request; if one ever appears it belongs in the
        // user's own browser, with their knowledge, not silently in here.
        if url.scheme == Scheme.name || url.scheme == "about" || url.scheme == "blob" {
            decisionHandler(.allow, preferences)
        } else {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel, preferences)
        }
    }

    func webView(_ webView: WKWebView,
                 decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        decisionHandler(response.canShowMIMEType ? .allow : .download)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if probingShot { runShotProbe() }
        else if probingExport { runExportProbe() }
        else if probingMic { runMicProbe() }
        else if probing { runProbe() }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        report("navigation failed: \(error.localizedDescription)")
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        report("could not load the app: \(error.localizedDescription)")
    }

    // MARK: Downloads — the export path

    func download(_ download: WKDownload,
                  decideDestinationUsing response: URLResponse,
                  suggestedFilename: String,
                  completionHandler: @escaping (URL?) -> Void) {
        if probingExport {
            // Exercise the whole download path without a modal panel: policy ->
            // didBecome download -> destination -> bytes on disk.
            let temp = FileManager.default.temporaryDirectory
                .appendingPathComponent("sprachwerk-probe-\(UUID().uuidString)")
                .appendingPathExtension("json")
            probeDestination = temp
            try? FileManager.default.removeItem(at: temp)
            return completionHandler(temp)
        }

        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        panel.canCreateDirectories = true
        panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        panel.begin { result in
            guard result == .OK, let url = panel.url else { return completionHandler(nil) }
            // WKDownload refuses to overwrite, so clear the way first.
            try? FileManager.default.removeItem(at: url)
            completionHandler(url)
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard probingExport, let url = probeDestination else { return }
        let size = (try? Data(contentsOf: url).count) ?? -1
        let head = String((try? String(contentsOf: url, encoding: .utf8))?.prefix(60) ?? "<unreadable>")
        print("EXPORT savedBytes=\(size) head=\(head)")
        NSApp.terminate(nil)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if probingExport { print("EXPORT_FAIL \(error.localizedDescription)"); NSApp.terminate(nil); return }
        report("the export could not be saved: \(error.localizedDescription)")
    }

    // MARK: File input — the import path

    func webView(_ webView: WKWebView,
                 runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.canChooseFiles = true
        panel.allowedContentTypes = [.json]
        panel.begin { completionHandler($0 == .OK ? panel.urls : nil) }
    }

    // MARK: Microphone — shadowing and Speak-a-Minute
    //
    // The learner is asked once by macOS itself; after that this grants it, so
    // a recording drill does not stop to ask on every take.

    func webView(_ webView: WKWebView,
                 requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo,
                 type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(.grant)
    }

    // MARK: JS panels

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = "Sprachwerk"
        alert.informativeText = message
        alert.addButton(withTitle: "OK")
        alert.beginSheetModal(for: window) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = "Sprachwerk"
        alert.informativeText = message
        alert.addButton(withTitle: "Continue")
        alert.addButton(withTitle: "Cancel")
        alert.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
                 defaultText: String?, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (String?) -> Void) {
        let alert = NSAlert()
        alert.messageText = "Sprachwerk"
        alert.informativeText = prompt
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 300, height: 24))
        field.stringValue = defaultText ?? ""
        alert.accessoryView = field
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        alert.beginSheetModal(for: window) {
            completionHandler($0 == .alertFirstButtonReturn ? field.stringValue : nil)
        }
    }

    // MARK: Reporting

    private func report(_ message: String) {
        if probing { print("ERROR \(message)"); return }
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = "Sprachwerk"
        alert.informativeText = message
        alert.addButton(withTitle: "OK")
        alert.runModal()
    }

    // MARK: Probe
    //
    // `--probe` answers the only questions that cannot be checked from outside
    // the WebView: which browser APIs survive in here, and whether what the app
    // stores is still there on the next launch. Run it twice — the second run
    // reports the first run's marker, which is the persistence proof.

    /// Reproduces exactly what `src/lib/download.ts` does, so what is measured
    /// here is the path the Export button actually takes.
    private func runExportProbe() {
        let js = """
        await new Promise((r) => setTimeout(r, 2500));
        const blob = new Blob([JSON.stringify({ probe: true, at: Date.now() })],
                              { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = 'sprachwerk-probe.json'; a.rel = 'noopener';
        a.style.display = 'none';
        document.body.append(a); a.click(); a.remove();
        return 'clicked';
        """
        web.callAsyncJavaScript(js, in: nil, in: .page) { result in
            if case .failure(let error) = result {
                print("EXPORT_FAIL could not run: \(error)")
                NSApp.terminate(nil)
            }
        }
        // A download that never starts must fail the probe rather than hang.
        DispatchQueue.main.asyncAfter(deadline: .now() + 25) {
            if self.probeDestination == nil {
                print("EXPORT_FAIL no download was ever offered")
                NSApp.terminate(nil)
            }
        }
    }

    /// Records a real half-second of audio through the same APIs the
    /// shadowing drill uses, and reports whether bytes came back. This is the
    /// one feature that cannot be checked by asking whether an API exists:
    /// macOS can hand back a stream that produces silence, or nothing at all.
    private func runMicProbe() {
        let js = """
        // A listed voice is not speech. Speak a real de-DE utterance silently and
        // report the events the app depends on: dictation, minimal pairs and
        // shadowing all drive playback from onstart/onend.
        const tts = await new Promise((resolve) => {
          const events = [];
          const u = new SpeechSynthesisUtterance("Der Zug faehrt um acht Uhr ab.");
          u.lang = "de-DE"; u.volume = 0; u.rate = 1.2;
          u.onstart = () => events.push("start");
          u.onboundary = () => { if (!events.includes("boundary")) events.push("boundary"); };
          u.onend = () => resolve({ events, ok: events.includes("start") });
          u.onerror = (e) => resolve({ events, ok: false, error: String(e.error || e) });
          setTimeout(() => resolve({ events, ok: events.includes("start"), timedOut: true }), 12000);
          speechSynthesis.speak(u);
        });

        try {
          // Time-box it: if macOS is waiting on its own permission dialog this
          // never settles, and a hang is indistinguishable from a failure.
          const stream = await Promise.race([
            navigator.mediaDevices.getUserMedia({ audio: true }),
            new Promise((_, rej) => setTimeout(() => rej(new Error("timed out waiting for the microphone permission dialog")), 15000))
          ]);
          const track = stream.getAudioTracks()[0];
          const mime = MediaRecorder.isTypeSupported("audio/mp4")
            ? "audio/mp4"
            : (MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "");
          const rec = mime ? new MediaRecorder(stream, { mimeType: mime })
                           : new MediaRecorder(stream);
          const chunks = [];
          rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
          const done = new Promise((r) => { rec.onstop = r; });
          rec.start();
          await new Promise((r) => setTimeout(r, 1200));
          rec.stop();
          await done;
          const blob = new Blob(chunks, { type: rec.mimeType });

          // Store and read it back: recordings live in IndexedDB.
          const db = await new Promise((res, rej) => {
            const r = indexedDB.open("sprachwerk-mic-probe", 1);
            r.onupgradeneeded = () => r.result.createObjectStore("s");
            r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
          });
          await new Promise((res, rej) => {
            const t = db.transaction("s", "readwrite");
            t.objectStore("s").put(blob, "take");
            t.oncomplete = res; t.onerror = () => rej(t.error);
          });
          const back = await new Promise((res, rej) => {
            const t = db.transaction("s", "readonly");
            const q = t.objectStore("s").get("take");
            q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
          });

          stream.getTracks().forEach((t) => t.stop());
          return JSON.stringify({
            ok: true, tts, label: track.label, mimeType: rec.mimeType,
            bytes: blob.size, storedBytes: back ? back.size : 0,
            roundTrip: !!back && back.size === blob.size
          });
        } catch (e) {
          return JSON.stringify({ ok: false, tts, error: String(e && e.name ? e.name + ": " + e.message : e) });
        }
        """
        web.callAsyncJavaScript(js, in: nil, in: .page) { result in
            switch result {
            case .success(let value): print("MIC \(value)")
            case .failure(let error): print("MIC_ERR \(error)")
            }
            NSApp.terminate(nil)
        }
    }

    /// Renders the real window to a PNG, so the layout can be looked at rather
    /// than assumed. This is how the title bar was checked against the app's own
    /// nav row, which sits in the top pixels and would be overdrawn by a
    /// transparent full-size titlebar.
    private func runShotProbe() {
        let path = CommandLine.arguments.last ?? "/tmp/sprachwerk-shot.png"
        // Give React, the route chunk and Dexie time to settle before looking.
        DispatchQueue.main.asyncAfter(deadline: .now() + 6) {
            let config = WKSnapshotConfiguration()
            config.rect = self.web.bounds
            self.web.takeSnapshot(with: config) { image, error in
                guard let image, let tiff = image.tiffRepresentation,
                      let rep = NSBitmapImageRep(data: tiff),
                      let png = rep.representation(using: .png, properties: [:]) else {
                    print("SHOT_FAIL " + (error?.localizedDescription ?? "no image"))
                    NSApp.terminate(nil); return
                }
                try? png.write(to: URL(fileURLWithPath: path))
                print("SHOT " + path + " " + String(Int(image.size.width)) + "x" + String(Int(image.size.height)))
                NSApp.terminate(nil)
            }
        }
    }

    private func runProbe() {
        let js = """
        // didFinish fires at document load, which is before React has booted,
        // loaded its route chunk and seeded Dexie. Judging the app by what is on
        // screen at that moment reports a blank page for a perfectly good build,
        // so wait for the first real paint.
        const mounted = await new Promise((resolve) => {
          const deadline = Date.now() + 15000;
          const tick = () => {
            const root = document.querySelector('#root');
            if (root && (document.body.innerText || '').trim().length > 40) return resolve(true);
            if (Date.now() > deadline) return resolve(false);
            setTimeout(tick, 100);
          };
          tick();
        });

        const out = {
          origin: location.origin,
          secureContext: isSecureContext,
          indexedDB: !!window.indexedDB,
          mediaDevices: !!navigator.mediaDevices,
          getUserMedia: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
          MediaRecorder: typeof MediaRecorder !== 'undefined',
          speechSynthesis: !!window.speechSynthesis,
          asr: !!(window.SpeechRecognition || window.webkitSpeechRecognition),
          subtleCrypto: !!(window.crypto && window.crypto.subtle),
          rootMounted: mounted,
          visibleText: (document.body.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 220),
          title: document.title,
          hash: location.hash,
          navLinks: document.querySelectorAll('nav a').length,
          historyOk: (() => { try { history.replaceState({}, '', location.href); return true; }
                              catch (e) { return String(e); } })(),
          pushStateOk: (() => { try { history.pushState({}, '', '#/probe'); history.back(); return true; }
                                catch (e) { return String(e); } })(),
          consoleErrors: (window.__probeErrors || []).slice(0, 5)
        };

        // German voices arrive asynchronously on first call.
        const voices = await new Promise((resolve) => {
          const read = () => speechSynthesis.getVoices();
          let v = read();
          if (v.length) return resolve(v);
          speechSynthesis.onvoiceschanged = () => resolve(read());
          setTimeout(() => resolve(read()), 1500);
        });
        out.voicesTotal = voices.length;
        out.voicesGerman = voices.filter((x) => (x.lang || '').toLowerCase().startsWith('de')).map((x) => x.name);

        // Is this origin's storage evictable? The web build has to ask the
        // browser for persistence and is often refused; a WKWebView app's data
        // lives in the app container, so the answer should differ. Settings
        // shows this to the learner, so it must be measured, not assumed.
        try {
          out.storageApi = !!(navigator.storage && navigator.storage.persist);
          if (out.storageApi) {
            out.persistedBefore = await navigator.storage.persisted();
            out.persistReturned = await navigator.storage.persist();
            out.persistedAfter = await navigator.storage.persisted();
            const est = await navigator.storage.estimate();
            out.quotaMB = Math.round((est.quota || 0) / 1048576);
          }
        } catch (e) { out.storageApi = 'threw: ' + String(e); }

        // Persistence: write a marker once, then report it on every later run.
        try {
          const db = await new Promise((res, rej) => {
            const r = indexedDB.open('sprachwerk-probe', 1);
            r.onupgradeneeded = () => r.result.createObjectStore('s');
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
          });
          const read = () => new Promise((res, rej) => {
            const t = db.transaction('s', 'readonly');
            const q = t.objectStore('s').get('marker');
            q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
          });
          let marker = await read();
          out.markerFromPreviousRun = marker ? marker.stamp : null;
          if (!marker) {
            await new Promise((res, rej) => {
              const t = db.transaction('s', 'readwrite');
              t.objectStore('s').put({ stamp: new Date().toISOString(),
                                       blob: new Blob([new Uint8Array([7,8,9])]) }, 'marker');
              t.oncomplete = res; t.onerror = () => rej(t.error);
            });
            out.markerWritten = true;
          } else {
            out.markerBlobIntact = marker.blob instanceof Blob && marker.blob.size === 3;
          }
        } catch (e) { out.idbError = String(e); }

        // The app's own database, seeded by the running build.
        try {
          const names = await indexedDB.databases();
          out.databases = names.map((d) => d.name);
        } catch (e) { out.databasesError = String(e); }

        // Every route but the dashboard is a lazy chunk that has never been
        // fetched. Under a custom scheme with base './' a chunk URL that
        // resolves wrongly fails only when the route is first opened, so walk
        // them all and look for real text on each.
        const routes = ["/read","/grammar","/produce","/report","/audio","/cognates","/factory","/settings"];
        out.routes = {};
        for (const route of routes) {
          location.hash = "#" + route;
          const ok = await new Promise((resolve) => {
            const deadline = Date.now() + 8000;
            const tick = () => {
              const text = (document.body.innerText || "").trim();
              if (text.length > 60) return resolve(text.length);
              if (Date.now() > deadline) return resolve(0);
              setTimeout(tick, 80);
            };
            setTimeout(tick, 120);
          });
          out.routes[route] = ok;
        }
        // Settings now reports whether storage is evictable, and that report is
        // decided from location.protocol. Read back what it actually says, so a
        // regression that tells a native-app user their data is "At risk"
        // cannot ship silently.
        try {
          location.hash = "#/settings";
          await new Promise((r) => setTimeout(r, 900));
          const text = (document.body.innerText || "").replace(/\\s+/g, " ");
          const at = text.indexOf("Storage");
          out.storageRow = at < 0 ? null : text.slice(at, at + 180);
          out.protectButton = [...document.querySelectorAll("button")]
            .some((b) => (b.textContent || "").trim() === "Protect");
        } catch (e) { out.storageRowError = String(e); }

        location.hash = "#/";
        out.cspViolations = (window.__cspViolations || []).slice(0, 8);
        out.errorsAfterWalk = (window.__probeErrors || []).slice(0, 8);

        return JSON.stringify(out);
        """

        web.callAsyncJavaScript(js, in: nil, in: .page) { result in
            switch result {
            case .success(let value): print("PROBE \(value)")
            case .failure(let error): print("PROBE_ERR \(error)")
            }
            NSApp.terminate(nil)
        }
    }
}

// MARK: - main

let app = NSApplication.shared
let controller = Controller()
app.delegate = controller
app.setActivationPolicy(.regular)
app.run()
