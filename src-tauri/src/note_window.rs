// メモを別に開いたウィンドウ（名前が note- で始まる）を、画面に出す。ウィンドウは画面の側が作る（ui/platform/noteWindows.ts）。

use tauri::{AppHandle, Manager};

use crate::window_bounds::fit_into_current_screen;

// 隠して作られたウィンドウを、作業領域に収まる所へ寄せてから出す。出してから動かすと、動くところが見えてしまう。
#[tauri::command]
pub fn show_note_window(app: AppHandle, label: String) -> Result<(), String> {
  let window = app.get_webview_window(&label).ok_or_else(|| format!("no such window: {label}"))?;
  // 寄せられなくても、OS が決めた位置と大きさのまま出すだけなので、続ける。
  if let Err(error) = fit_into_current_screen(&window.as_ref().window()) {
    log::warn!("cannot fit the note window into the screen: {error}");
  }
  window.show().and_then(|()| window.set_focus()).map_err(|error| error.to_string())
}
