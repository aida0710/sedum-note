// 更新で入れ替えたアプリを開き直す（画面の「更新して再起動」）。
//
// macOS では、Tauri の再起動（request_restart）を使わない。Tauri は古いプロセスが終わる前に新しいプロセスを起動するので、
// 同じアプリが 2 つ動いている間ができ、Dock が新しい方を、固定してあるアイコンとは別のアイコンで出す
// （https://github.com/tauri-apps/tauri/issues/16449）。Tauri が直ったら、macOS も request_restart にする。

use tauri::AppHandle;

#[cfg(target_os = "macos")]
const OPEN_AFTER_EXIT_SCRIPT: &str = include_str!("open_after_exit.sh");

#[tauri::command]
pub fn relaunch_app(app: AppHandle) {
  #[cfg(target_os = "macos")]
  match open_bundle_after_exit(&app) {
    Ok(()) => return app.exit(0),
    // .app の中で動いていない（開発中）か、シェルを起動できなかった。アイコンが 2 つになっても、再起動はする。
    Err(error) => log::warn!("cannot reopen the app after it exits: {error}"),
  }
  app.request_restart();
}

// このプロセスが終わったら .app を開くシェルを、このプロセスと一緒に終わらない形で起動する。
#[cfg(target_os = "macos")]
fn open_bundle_after_exit(app: &AppHandle) -> std::io::Result<()> {
  use std::os::unix::process::CommandExt;
  use std::process::{Command, Stdio};

  let executable = tauri::process::current_binary(&tauri::Manager::env(app))?;
  let bundle = bundle_containing(&executable)
    .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::NotFound, "the app is not running from a .app bundle"))?;
  Command::new("/bin/sh")
    .args(["-c", OPEN_AFTER_EXIT_SCRIPT, "open_after_exit.sh"])
    .arg(std::process::id().to_string())
    .arg(bundle)
    .arg(&executable)
    .stdin(Stdio::null())
    .stdout(Stdio::null())
    .stderr(Stdio::null())
    .process_group(0)
    .spawn()?;
  Ok(())
}

// <名前>.app/Contents/MacOS/<実行ファイル> から、.app の場所を出す。
#[cfg(target_os = "macos")]
fn bundle_containing(executable: &std::path::Path) -> Option<&std::path::Path> {
  executable
    .ancestors()
    .nth(3)
    .filter(|bundle| bundle.extension().is_some_and(|extension| extension == "app"))
}
