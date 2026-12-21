#!/bin/bash
# macOS の更新の予行。古いバージョン（0.0.1）のアプリを作って Dock に固定し、渡した新しいアプリへ実際に更新させる。
# 更新のあとに、新しいアプリが 1 つだけ動いていて、Dock のアイコンが固定した 1 つのままであることを確かめる。
# 更新元はこのランナーの中の HTTP サーバーにし、latest.json はリリースと同じスクリプトで書く。
# /Applications にアプリを入れ、Dock の設定を書き換えるので、CI のランナーでだけ流す。
# 使い方: scripts/ci/rehearse-macos-update.sh <新しいアプリの .app.tar.gz>（隣に署名の .sig があること）
set -euo pipefail
new_archive=$1

readonly OLD_VERSION=0.0.1
readonly UPDATE_SERVER_PORT=8765
readonly INSTALLED_APP="/Applications/Sedum Note.app"
readonly WORK_DIRECTORY=update-rehearsal
# ダウンロードと入れ替えは数秒で済む。ランナーが遅いときのために余裕を見た上限。
readonly RELAUNCH_WAIT_SECONDS=60
# 新しいアプリが動き始めてから、Dock のアイコンが落ち着くまでの時間。
readonly DOCK_SETTLE_SECONDS=5

fail() {
  echo "$1" >&2
  cat "$WORK_DIRECTORY"/*.log >&2 || true
  exit 1
}

# Dock にあるこのアプリのアイコンごとに、起動中の印が付いているか（true・false）を 1 行ずつ出す。
dock_icons() {
  osascript <<'APPLESCRIPT'
set runningMarks to ""
tell application "System Events" to tell process "Dock"
  repeat with dockItem in (UI elements of list 1 whose name is "Sedum Note")
    set runningMarks to runningMarks & (value of attribute "AXIsApplicationRunning" of dockItem) & linefeed
  end repeat
end tell
return text 1 thru -1 of runningMarks
APPLESCRIPT
}

installed_version() {
  /usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" "$INSTALLED_APP/Contents/Info.plist"
}

if [ ! -f "$new_archive.sig" ]; then
  echo "the build is not signed (no signing key in this run); skipping the rehearsal"
  exit 0
fi
new_version=$(jq -r .version src-tauri/tauri.conf.json)

mkdir -p "$WORK_DIRECTORY/served"
cp "$new_archive" "$WORK_DIRECTORY/served/new.app.tar.gz"
cp "$new_archive.sig" "$WORK_DIRECTORY/served/new.app.tar.gz.sig"
node scripts/release/writeUpdateManifest.mjs --version "$new_version" \
  --base-url "http://127.0.0.1:$UPDATE_SERVER_PORT" --directory "$WORK_DIRECTORY/served" --output "$WORK_DIRECTORY/served/latest.json" \
  darwin-aarch64-app=new.app.tar.gz

npx tauri build --features update-rehearsal --target aarch64-apple-darwin --bundles app --config "{\"version\":\"$OLD_VERSION\",\"bundle\":{\"createUpdaterArtifacts\":false},\"plugins\":{\"updater\":{\"endpoints\":[\"http://127.0.0.1:$UPDATE_SERVER_PORT/latest.json\"],\"dangerousInsecureTransportProtocol\":true}}}"
# 前の手順で起動したアプリが残っていると、更新したアプリと数え間違える。
pkill -x sedum-note || true
ditto "src-tauri/target/aarch64-apple-darwin/release/bundle/macos/Sedum Note.app" "$INSTALLED_APP"

defaults write com.apple.dock persistent-apps -array-add \
  "<dict><key>tile-data</key><dict><key>file-data</key><dict><key>_CFURLString</key><string>$INSTALLED_APP</string><key>_CFURLStringType</key><integer>0</integer></dict></dict></dict>"
killall Dock
sleep "$DOCK_SETTLE_SECONDS"

(cd "$WORK_DIRECTORY/served" && exec python3 -m http.server "$UPDATE_SERVER_PORT" --bind 127.0.0.1 > ../server.log 2>&1) &
update_server=$!
trap 'kill "$update_server"' EXIT
sleep 1

open --stdout "$PWD/$WORK_DIRECTORY/app.log" --stderr "$PWD/$WORK_DIRECTORY/app.log" "$INSTALLED_APP"
old_pid=$(pgrep -x sedum-note) || fail "the old version did not start"

for ((waited = 0; waited < RELAUNCH_WAIT_SECONDS; waited++)); do
  running_pids=$(pgrep -x sedum-note || true)
  if [ -n "$running_pids" ] && [ "$running_pids" != "$old_pid" ]; then
    break
  fi
  sleep 1
done
sleep "$DOCK_SETTLE_SECONDS"

running_pids=$(pgrep -x sedum-note || true)
icons=$(dock_icons)
echo "installed version: $(installed_version)"
echo "old process: $old_pid, running processes: ${running_pids//$'\n'/ }"
echo "Dock icons (running?): ${icons//$'\n'/ }"

[ "$(installed_version)" = "$new_version" ] || fail "the old version did not update itself to $new_version"
[ -n "$running_pids" ] || fail "the updated app did not start again"
[ "$(wc -l <<< "$running_pids")" -eq 1 ] || fail "more than one instance of the app is running"
[ "$running_pids" != "$old_pid" ] || fail "the old version is still running"
[ "$icons" = true ] || fail "the updated app is not on the Dock icon the app was pinned to"
