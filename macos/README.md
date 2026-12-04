# Sprachwerk.app — the macOS wrapper

```bash
npm run app
open dist-mac/Sprachwerk.app
```

A native window around the same web build. It adds no features and removes
none: `Contents/Resources/web` is exactly what `vite build` produces.

```
macos/Sprachwerk.swift   the whole wrapper (one file)
macos/makeicon.swift     draws the icon with Core Graphics
scripts/build-app.sh     npm run app
```

Build inputs are macOS and the Xcode Command Line Tools. No Rust, no Electron,
no extra npm packages. The result is ~1.8 MB.

---

## Two things that must never change

IndexedDB is partitioned by origin, and the origin here is the custom URL
scheme. **Everything the learner owns lives in IndexedDB.**

| Constant | Where | What breaks if it changes |
|---|---|---|
| `sprachwerk://app` | `Scheme` in `Sprachwerk.swift` | Every card, review, recording and piece of writing becomes unreachable — orphaned under an origin nothing loads. |
| `com.sprachwerk.app` | `BUNDLE_ID` in `scripts/build-app.sh` | The data container moves. Same outcome. |

Treat both as a file format. Changing either is a silent, total data loss that
looks exactly like a fresh install.

Data survives a rebuild — measured: a marker written before `npm run app` was
read back by the rebuilt app. It is the bundle id and the scheme that carry it,
not the signature, which is ad-hoc and therefore different on every build.

Your data lives under `~/Library/WebKit/com.sprachwerk.app/WebsiteData` (confirmed on disk). Back that up, or
better, use Export — which is the format-stable copy.

**The signing step must not use `--options runtime`.** The hardened runtime
revokes microphone access unless the binary carries
`com.apple.security.device.audio-input`, which an ad-hoc signature cannot. With
it, `getUserMedia` never settles: no prompt, no error, no recording. That was
measured, and it is why the flag is gone.

## Why a custom scheme rather than `file://`

`file://` gets an **opaque origin** in WebKit, and IndexedDB is unavailable on
one. The app would launch and store nothing.

A scheme registered through `setURLSchemeHandler` gets a real, stable origin.
Measured inside the built bundle:

| | |
|---|---|
| `location.origin` | `sprachwerk://app` |
| `isSecureContext` | ✅ — so `crypto.subtle` and the media APIs stay available |
| IndexedDB + Blob round trip | ✅, and survives quit/relaunch |
| `history.pushState` / `replaceState` | ✅ — HashRouter works unchanged |

## What the delegates are for

A bare `WKWebView` silently drops things a browser does for free. Each delegate
restores exactly one, and each is load-bearing — remove one and a feature
disappears with no error message.

| Delegate | Restores |
|---|---|
| `runOpenPanelWith` | `<input type="file">` — the only path for **import** |
| `WKDownloadDelegate` | `<a download>` — the only path for **export** |
| `runJavaScriptConfirmPanel` | `window.confirm` before a destructive import |
| `requestMediaCapturePermissionFor` | the microphone |
| the Edit menu | Cmd-V, without which the Reader cannot be pasted into |

`Content-Security-Policy` is set on every response, so "no network at runtime"
is a property of the container rather than a promise made by the code inside it.
Note that a scheme source has to be bare: `'sprachwerk:'` in quotes is invalid
and silently drops the whole directive. Everything here is same-origin, so
`'self'` carries it. `--probe` reports `securitypolicyviolation` events, which
is the only way a broken policy shows up — a blocked request raises no error.

## The probes

The only way to check what survives inside a WKWebView is from inside it.

```bash
APP=dist-mac/Sprachwerk.app/Contents/MacOS/Sprachwerk

$APP --probe              # APIs, voices, every route, CSP violations, persistence
$APP --probe-backup DIR   # the backup bridge, against a scratch folder
$APP --probe-export       # drives a real <a download>, reports bytes on disk
$APP --probe-mic          # records ~1s, round-trips it through IndexedDB; also TTS
$APP --probe-shot out.png # renders the window to a PNG
```

What they reported on the shipped build:

| | |
|---|---|
| all 8 lazy routes | render real content; 0 CSP violations, 0 console errors |
| export | 33 bytes on disk through the full `WKDownload` path |
| microphone | `audio/mp4`, 31,706 bytes, stored and read back byte-identical |
| speech synthesis | `de-DE` utterance fires `start` and `boundary` |
| persistence | marker survives quit, relaunch, and a full rebuild |
| storage quota | 19,661 MB, against 1,589 MB for the same build in a browser |
| Settings storage row | reports the app container; no Protect button offered |
| backup bridge | writes, reads back, rotates, and refuses a body-less write |
| folder bookmark | survives a round trip through `bookmarkData` |

`--probe` writes a marker on its first run and reports it on every later run, so
running it twice is the persistence proof.

### `navigator.storage.persisted()` is false here, and it is wrong

The probe measures `persistedBefore: false`, `persistReturned: false`,
`persistedAfter: false` — and, in the same run, a marker written by a launch two
hours earlier. WKWebView answers "not persistent" while the data plainly
persists, because the flag describes browser eviction and this is an app
container: the database lives in `~/Library/WebKit/com.sprachwerk.app` and
nothing reclaims it.

Taking the flag at face value would have shipped a native app that tells its own
user their progress is at risk and that Safari will delete it in seven days,
with a button advising them to install the macOS app they are already running.
`src/db/persist.ts` therefore branches on `location.protocol === 'sprachwerk:'`
rather than on the flag, and the probe reads the Settings row back so that
regression cannot ship quietly.

`--probe-mic` runs in the foreground on purpose. Run as a background
(`.accessory`) process it timed out with no prompt and no rejection; in the
foreground it returned audio. The permission dialog needing an active app is the
likely reason rather than a demonstrated one — what is certain is that the
foreground run is the one that works.

## Updating

Content is compiled into the JS bundle, so after editing anything in `/content`:

```bash
npm run app
```

The learner's data is untouched by a rebuild — it belongs to the origin, not to
the bundle.

## Known one-time step

The first time a recording drill runs, macOS asks for microphone access. That
dialog is the OS's and has to be accepted by hand, once. Until it is answered
`getUserMedia` neither resolves nor rejects — which is why the probe time-boxes
it rather than hanging, and why `--probe-mic` runs in the foreground.

### The backup bridge

The learner picks a folder; the wrapper writes to it. The split is deliberate:
**Swift owns the folder and both filenames, and the page only ever sends the
JSON body.** A filename crossing that boundary would be a path-traversal hole
for anything that ever managed to run inside the web view, and there is no
reason for the page to know where the folder is.

The handler is a `WKScriptMessageHandlerWithReply`, so a failure arrives at the
page as a real message — "The disk is full", not a shrug. Settings shows that
string verbatim, which is the whole point of a backup that reports on itself.

The folder is stored as a bookmark rather than a path, so it still resolves
after being renamed or moved, which is ordinary inside a synced drive.
`--probe-backup` resolves one round trip and reports `BOOKMARK ok`.

Three `NS…FolderUsageDescription` keys are in the Info.plist, on the theory
that a folder chosen through an open panel is accessible for that run only and
the second launch reaches it cold — the same shape as the microphone under the
hardened runtime.

What is measured, rather than assumed, is the outcome. With the keys present,
`tccutil reset SystemPolicyDocumentsFolder com.sprachwerk.app` run first and the
app launched through `open -n -a` so that it is its own responsible process
rather than inheriting a shell's file access, a write into `~/Documents`
landed: `ready: true`, write and read-back correct, rotation intact, bookmark
resolving. Whether the keys are what made that work is not established — only
that it works with them.

That is also why `--probe-out` exists: a probe launched through `open` has
nowhere to print.
