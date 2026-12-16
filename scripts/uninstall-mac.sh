#!/bin/sh
# Removes the login service and /Applications/Jarvis.app. Leaves your data and code alone.
for LABEL in local.jarvis.server local.jarvis.helper-agent; do
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
done
pkill -x Jarvis 2>/dev/null || true
rm -rf /Applications/Jarvis.app "$(dirname "$0")/../bin/JarvisHelper.app"
echo "✓ Removed the login service and Jarvis.app. Remove the Dock icon by dragging it out."
