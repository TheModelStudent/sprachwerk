#!/bin/bash
#
# Builds Sprachwerk.app — the macOS wrapper around the same web build.
#
#   npm run app
#
# Needs nothing but macOS and the Xcode Command Line Tools: no Rust, no
# Electron, no extra npm packages. The whole wrapper is one Swift file.
#
# Run this again after editing anything in /content — the content is compiled
# into the JS bundle, so the app only sees it once it has been rebuilt.
#
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$(pwd)"

APP_NAME="Sprachwerk"
BUNDLE_ID="com.sprachwerk.app"      # PERMANENT: see the note in macos/Sprachwerk.swift
OUT="$ROOT/dist-mac"
APP="$OUT/$APP_NAME.app"
BUILD="$ROOT/.build-mac"

bold() { printf '\033[1m%s\033[0m\n' "$1"; }
dim()  { printf '\033[2m%s\033[0m\n' "$1"; }

if [ "$(uname -s)" != "Darwin" ]; then
  echo "This builds a macOS app and only runs on macOS." >&2
  exit 1
fi

if ! command -v swiftc >/dev/null 2>&1; then
  echo "swiftc not found. Install the Xcode Command Line Tools:" >&2
  echo "    xcode-select --install" >&2
  exit 1
fi

rm -rf "$APP" "$BUILD"
mkdir -p "$BUILD" "$APP/Contents/MacOS" "$APP/Contents/Resources"

# --- 1. the web build -------------------------------------------------------
bold "1/5  Building the web app"
SPRACHWERK_TARGET=app npx vite build --logLevel warn
dim "     $(find "$ROOT/dist-app" -type f | wc -l | tr -d ' ') files"

# --- 2. the wrapper ---------------------------------------------------------
bold "2/5  Compiling the wrapper"
swiftc -O -target "$(uname -m)-apple-macosx12.0" \
  -o "$APP/Contents/MacOS/$APP_NAME" \
  "$ROOT/macos/Sprachwerk.swift"

# --- 3. the icon ------------------------------------------------------------
bold "3/5  Drawing the icon"
swiftc -O -o "$BUILD/makeicon" "$ROOT/macos/makeicon.swift"
"$BUILD/makeicon" "$BUILD/$APP_NAME.iconset" >/dev/null
iconutil -c icns "$BUILD/$APP_NAME.iconset" -o "$APP/Contents/Resources/$APP_NAME.icns"

# --- 4. assemble ------------------------------------------------------------
bold "4/5  Assembling the bundle"
cp -R "$ROOT/dist-app" "$APP/Contents/Resources/web"

VERSION="$(node -p "require('$ROOT/package.json').version || '1.0.0'")"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>$APP_NAME</string>
  <key>CFBundleDisplayName</key><string>$APP_NAME</string>
  <key>CFBundleExecutable</key><string>$APP_NAME</string>
  <key>CFBundleIdentifier</key><string>$BUNDLE_ID</string>
  <key>CFBundleIconFile</key><string>$APP_NAME</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.education</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSSupportsAutomaticTermination</key><false/>
  <!-- Without these two strings macOS kills the process the moment the web app
       touches the microphone, rather than showing a prompt. Shadowing,
       Speak-a-Minute and the pronunciation check all need them. -->
  <key>NSMicrophoneUsageDescription</key>
  <string>Sprachwerk records your voice for shadowing and speaking practice. Recordings stay on this Mac.</string>
  <key>NSSpeechRecognitionUsageDescription</key>
  <string>Sprachwerk compares what you said with the target sentence to show which sounds came through.</string>
  <!-- The backup folder is almost always inside one of these three, and they
       are TCC-protected. A folder chosen through an open panel is accessible
       for that run; the second launch reaches it cold. Measured with these
       keys present, after resetting the app's Documents approval and
       launching it as its own responsible process, the write lands. -->
  <key>NSDocumentsFolderUsageDescription</key>
  <string>Sprachwerk writes your progress to the backup folder you chose, so it survives this Mac.</string>
  <key>NSDesktopFolderUsageDescription</key>
  <string>Sprachwerk writes your progress to the backup folder you chose, so it survives this Mac.</string>
  <key>NSDownloadsFolderUsageDescription</key>
  <string>Sprachwerk writes your progress to the backup folder you chose, so it survives this Mac.</string>
</dict>
</plist>
PLIST

printf 'APPL????' > "$APP/Contents/PkgInfo"

# --- 5. sign ----------------------------------------------------------------
# Ad-hoc signing, deliberately WITHOUT the hardened runtime.
#
# `--options runtime` enables the hardened runtime, which revokes access to the
# microphone unless the binary also carries com.apple.security.device.audio-input.
# An ad-hoc signature cannot carry that entitlement, so enabling it denies the
# mic with no prompt and no error — shadowing and Speak-a-Minute simply never
# start. Measured: flags=0x10002(adhoc,runtime) and getUserMedia never settles.
#
# The app is not sandboxed, so without the hardened runtime macOS asks for the
# microphone the normal way, once.
bold "5/5  Signing"
codesign --force --deep --sign - --identifier "$BUNDLE_ID" "$APP"

codesign --verify --deep --strict "$APP" && dim "     signature ok (ad-hoc)"

rm -rf "$BUILD"

SIZE="$(du -sh "$APP" | cut -f1 | tr -d ' ')"
echo
bold "Built $APP  ($SIZE)"
echo
dim "  open \"$APP\"                      run it"
dim "  cp -R \"$APP\" /Applications/       install it"
echo
