#!/bin/sh
# Installs Jarvis on this Mac:
#  1. a LaunchAgent that starts the server at login and restarts it if it crashes
#  2. /Applications/Jarvis.app: Jarvis in his own window (Dock icon, ⌘Q, copy/paste)
#  3. bin/JarvisHelper.app at login (hidden): the global ⌥⌘J shortcut and Mac notifications
#  4. adds Jarvis.app to the Dock
# Re-run any time; it replaces the previous install. Undo: scripts/uninstall-mac.sh
set -e
cd "$(dirname "$0")/.."
DIR="$(pwd)"
LABEL="local.jarvis.server"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
NODE="$(command -v node)"
APP="/Applications/Jarvis.app"
HELPER="$DIR/bin/JarvisHelper.app"
HOTKEY_LABEL="local.jarvis.helper-agent"
HOTKEY_PLIST="$HOME/Library/LaunchAgents/$HOTKEY_LABEL.plist"
BUILD="$DIR/bin/app-build"

# Check what's needed before changing anything.
[ "$(uname)" = "Darwin" ] || { echo "Jarvis's Mac app needs macOS. Elsewhere, run: npm start"; exit 1; }
[ -n "$NODE" ] || { echo "Node.js 22 or newer is needed: https://nodejs.org (or: brew install node)"; exit 1; }
major=$("$NODE" -p 'process.versions.node.split(".")[0]')
[ "$major" -ge 22 ] || { echo "Node.js 22 or newer is needed (you have $("$NODE" -v))."; exit 1; }
command -v swiftc >/dev/null || { echo "The Xcode command line tools are needed: xcode-select --install"; exit 1; }
[ -f "$DIR/.env" ] || { cp "$DIR/.env.example" "$DIR/.env"; echo "Created .env from .env.example. Add your ANTHROPIC_API_KEY to it, then run this again."; exit 1; }
grep -q '^ANTHROPIC_API_KEY=..' "$DIR/.env" || { echo "Add your ANTHROPIC_API_KEY to .env, then run this again."; exit 1; }
[ -d "$DIR/node_modules" ] || (cd "$DIR" && npm install --omit=dev)

mkdir -p "$DIR/logs" "$HOME/Library/LaunchAgents"

echo "→ Login service ($PLIST)"
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>$LABEL</string>
    <key>ProgramArguments</key>
    <array>
        <string>$NODE</string>
        <string>--env-file-if-exists=.env</string>
        <string>server.js</string>
    </array>
    <key>WorkingDirectory</key>
    <string>$DIR</string>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>ThrottleInterval</key>
    <integer>10</integer>
    <key>StandardOutPath</key>
    <string>$DIR/logs/service.log</string>
    <key>StandardErrorPath</key>
    <string>$DIR/logs/service.log</string>
    <key>EnvironmentVariables</key>
    <dict>
        <key>PATH</key>
        <string>/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
    </dict>
</dict>
</plist>
EOF
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
# Right after a bootout, launchd sometimes refuses the bootstrap (error 5); one retry fixes it.
launchctl bootstrap "gui/$(id -u)" "$PLIST" || { sleep 2; launchctl bootstrap "gui/$(id -u)" "$PLIST"; }

echo "→ Building $APP and $HELPER"
rm -rf "$BUILD"
mkdir -p "$BUILD/icon.iconset"
swift "$DIR/app-src/icon.swift" "$BUILD/icon-1024.png"
for s in 16 32 128 256 512; do
  sips -z $s $s "$BUILD/icon-1024.png" --out "$BUILD/icon.iconset/icon_${s}x${s}.png" >/dev/null
  d=$((s * 2))
  sips -z $d $d "$BUILD/icon-1024.png" --out "$BUILD/icon.iconset/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$BUILD/icon.iconset" -o "$BUILD/Jarvis.icns"
# iPhone home-screen icon: full-bleed (iOS rounds the corners) with a larger reactor.
swift "$DIR/app-src/icon.swift" "$BUILD/icon-phone-1024.png" --fullbleed
sips -z 180 180 "$BUILD/icon-phone-1024.png" --out "$DIR/public/apple-touch-icon.png" >/dev/null
sips -z 64 64 "$BUILD/icon-1024.png" --out "$DIR/public/favicon.png" >/dev/null

# make_bundle <path.app> <executable> <bundle id> <display name> <extra plist keys>
make_bundle() {
  mkdir -p "$1/Contents/MacOS" "$1/Contents/Resources"
  cp "$BUILD/Jarvis.icns" "$1/Contents/Resources/Jarvis.icns"
  cat > "$1/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleIdentifier</key><string>$3</string>
    <key>CFBundleName</key><string>$4</string>
    <key>CFBundleDisplayName</key><string>$4</string>
    <key>CFBundleExecutable</key><string>$2</string>
    <key>CFBundleIconFile</key><string>Jarvis</string>
    <key>CFBundlePackageType</key><string>APPL</string>
    <key>CFBundleVersion</key><string>2</string>
    <key>CFBundleShortVersionString</key><string>2.0</string>
    <key>LSMinimumSystemVersion</key><string>12.0</string>
    <key>NSHighResolutionCapable</key><true/>
$5
</dict>
</plist>
PLIST
}

# The app: a window with Jarvis in it. Needs mic + speech recognition, and handles jarvis:// links.
make_bundle "$BUILD/Jarvis.app" Jarvis local.jarvis.app Jarvis "    <key>NSMicrophoneUsageDescription</key><string>Jarvis listens when you tap the reactor or press Space.</string>
    <key>NSSpeechRecognitionUsageDescription</key><string>Jarvis turns what you say into text so he can answer.</string>
    <key>CFBundleURLTypes</key><array><dict><key>CFBundleURLName</key><string>Jarvis</string><key>CFBundleURLSchemes</key><array><string>jarvis</string></array></dict></array>"
swiftc -O "$DIR/app-src/window.swift" -o "$BUILD/Jarvis.app/Contents/MacOS/Jarvis"
codesign --force --sign - "$BUILD/Jarvis.app" >/dev/null

# The helper: hidden; ⌥⌘J and notifications. Keeps the old bundle id so its notification permission carries over.
make_bundle "$BUILD/JarvisHelper.app" JarvisHelper local.jarvis.launcher Jarvis "    <key>LSUIElement</key><true/>"
swiftc -O "$DIR/app-src/main.swift" -o "$BUILD/JarvisHelper.app/Contents/MacOS/JarvisHelper"
codesign --force --sign - "$BUILD/JarvisHelper.app" >/dev/null

# Stop the old helper (it used to run from inside Jarvis.app) before replacing the app.
launchctl bootout "gui/$(id -u)/$HOTKEY_LABEL" 2>/dev/null || true
pkill -x Jarvis 2>/dev/null || true
rm -rf "$APP" "$HELPER"
cp -R "$BUILD/Jarvis.app" "$APP"
cp -R "$BUILD/JarvisHelper.app" "$HELPER"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$APP" "$HELPER" 2>/dev/null || true

echo "→ Global shortcut ⌥⌘J ($HOTKEY_PLIST)"
cat > "$HOTKEY_PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>$HOTKEY_LABEL</string>
    <key>ProgramArguments</key>
    <array>
        <string>$HELPER/Contents/MacOS/JarvisHelper</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>ThrottleInterval</key>
    <integer>10</integer>
    <key>LimitLoadToSessionType</key>
    <string>Aqua</string>
    <key>StandardErrorPath</key>
    <string>$DIR/logs/hotkey.log</string>
</dict>
</plist>
EOF
launchctl bootout "gui/$(id -u)/$HOTKEY_LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$HOTKEY_PLIST" || { sleep 2; launchctl bootstrap "gui/$(id -u)" "$HOTKEY_PLIST"; }

echo "→ Dock"
if ! defaults read com.apple.dock persistent-apps 2>/dev/null | grep -q "Jarvis.app"; then
  defaults write com.apple.dock persistent-apps -array-add \
    "<dict><key>tile-data</key><dict><key>file-data</key><dict><key>_CFURLString</key><string>file://$APP/</string><key>_CFURLStringType</key><integer>15</integer></dict></dict></dict>"
  killall Dock
fi

echo "✓ Installed. The server starts at login; click Jarvis in the Dock (or press ⌥⌘J) to open him."
