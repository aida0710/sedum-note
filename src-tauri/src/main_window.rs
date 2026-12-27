// 最初のウィンドウ（サイドバーとタブのあるウィンドウ）を画面に出す。メモを別に開いたウィンドウ（名前が note- で始まる）は扱わない。

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{AppHandle, Manager, WebviewWindow, WebviewWindowBuilder};

use crate::window_placement;

// tauri.conf.json で名前を付けていないウィンドウの、Tauri の既定の名前。
pub const MAIN_WINDOW_LABEL: &str = "main";

// 最初のウィンドウを作っている間か。作り終わるまでは get_webview_window で見つからないので、これを見ないと、続けて起動された
// ときに 2 つ目のウィンドウを作ってしまう。アプリは最初のウィンドウを作りながら起動するので、はじめは true。
pub struct MainWindowOpening {
  in_progress: AtomicBool,
}

impl Default for MainWindowOpening {
  fn default() -> Self {
    Self { in_progress: AtomicBool::new(true) }
  }
}

// 作ったばかりのウィンドウを、置く場所を決めてから出す。ウィンドウは隠れたまま作られる（tauri.conf.json の visible）。
// 出してから動かすと、動くところが見えてしまう。
pub fn place_and_show(window: &WebviewWindow) {
  window_placement::place(&window.as_ref().window());
  let _ = window.show();
  window.state::<MainWindowOpening>().in_progress.store(false, Ordering::Release);
}

// 最初のウィンドウを出して、前に持ってくる。隠していれば出し、閉じていれば（別に開いたウィンドウだけが残っている）作り直す。
// 作っている間は、作り終われば出るので、何もしない。
pub fn show_main_window(app: &AppHandle) {
  if app.state::<MainWindowOpening>().in_progress.load(Ordering::Acquire) {
    return;
  }
  let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
    if app.state::<MainWindowOpening>().in_progress.swap(true, Ordering::AcqRel) {
      return;
    }
    // Windows では、出来事の処理の中でウィンドウを作ると止まる（WebView2 の制限）ので、別のスレッドで作る。
    let app = app.clone();
    std::thread::spawn(move || {
      if let Err(error) = open_main_window(&app) {
        log::warn!("cannot open the main window again: {error}");
        app.state::<MainWindowOpening>().in_progress.store(false, Ordering::Release);
      }
    });
    return;
  };
  let _ = window.show();
  let _ = window.unminimize();
  let _ = window.set_focus();
}

// 最初のウィンドウが、閉じているか、隠れているか（常駐）。最小化は、Dock やタスクバーから戻せるので含めない。
#[cfg(target_os = "macos")]
pub fn is_closed_or_hidden(app: &AppHandle) -> bool {
  app.get_webview_window(MAIN_WINDOW_LABEL)
    .is_none_or(|window| !window.is_visible().unwrap_or(true) && !window.is_minimized().unwrap_or(false))
}

fn open_main_window(app: &AppHandle) -> tauri::Result<()> {
  let config = app.config().app.windows.iter().find(|window| window.label == MAIN_WINDOW_LABEL).ok_or(tauri::Error::WindowNotFound)?;
  let window = WebviewWindowBuilder::from_config(app, config)?.build()?;
  place_and_show(&window);
  window.set_focus()
}
