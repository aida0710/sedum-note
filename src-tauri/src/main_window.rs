// 最初のウィンドウ（サイドバーとタブのあるウィンドウ）を画面に出す。メモを別に開いたウィンドウ（名前が note- で始まる）は扱わない。

use tauri::{AppHandle, Manager, WebviewWindow, WebviewWindowBuilder};

use crate::window_placement;

// tauri.conf.json で名前を付けていないウィンドウの、Tauri の既定の名前。
pub const MAIN_WINDOW_LABEL: &str = "main";

// 作ったばかりのウィンドウを、置く場所を決めてから出す。ウィンドウは隠れたまま作られる（tauri.conf.json の visible）。
// 出してから動かすと、動くところが見えてしまう。
pub fn place_and_show(window: &WebviewWindow) {
  window_placement::place(&window.as_ref().window());
  let _ = window.show();
}

// 最初のウィンドウを出して、前に持ってくる。隠していれば出し、閉じていれば（別に開いたウィンドウだけが残っている）作り直す。
pub fn show_main_window(app: &AppHandle) {
  let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
    // Windows では、出来事の処理の中でウィンドウを作ると止まる（WebView2 の制限）ので、別のスレッドで作る。
    let app = app.clone();
    std::thread::spawn(move || {
      if let Err(error) = open_main_window(&app) {
        log::warn!("cannot open the main window again: {error}");
      }
    });
    return;
  };
  let _ = window.show();
  let _ = window.unminimize();
  let _ = window.set_focus();
}

fn open_main_window(app: &AppHandle) -> tauri::Result<()> {
  let config = app.config().app.windows.iter().find(|window| window.label == MAIN_WINDOW_LABEL).ok_or(tauri::Error::WindowNotFound)?;
  let window = WebviewWindowBuilder::from_config(app, config)?.build()?;
  place_and_show(&window);
  window.set_focus()
}
