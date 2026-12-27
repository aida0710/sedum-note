// 最初のウィンドウの位置と大きさを覚えて、次に開くときに同じ所へ置く。
// 覚えるかどうかは画面の設定で決め、画面から set_remember_window_placement で伝わる。設定を切ると、覚えたファイルを消す。
// 起動した直後（画面から設定が伝わる前）は、ファイルがあれば設定が入っているものとして、その場所に置く。

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State, Window, WindowEvent};

use crate::main_window::MAIN_WINDOW_LABEL;
use crate::window_bounds::{bounds_of, fills, fit_into, frame_size_of, set_bounds, work_area_of, FrameSize, WindowBounds, WorkArea};

// アプリの設定のフォルダに置く、覚えた位置と大きさのファイル。
const PLACEMENT_FILE_NAME: &str = "window-placement.json";

#[derive(Default)]
pub struct WindowPlacementMemory {
  enabled: AtomicBool,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
struct WindowPlacement {
  // 最大化していないときの位置と大きさ。最大化したままの位置と大きさしか見ていなければ None。
  bounds: Option<WindowBounds>,
  maximized: bool,
}

// 覚えるかどうかを切り替える。
#[tauri::command]
pub fn set_remember_window_placement(app: AppHandle, memory: State<WindowPlacementMemory>, enabled: bool) -> Result<(), String> {
  memory.enabled.store(enabled, Ordering::Relaxed);
  if enabled {
    return Ok(());
  }
  let file = placement_file(&app).map_err(|error| error.to_string())?;
  match std::fs::remove_file(file) {
    Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.to_string()),
    _ => Ok(()),
  }
}

// 作ったばかりのウィンドウを、覚えた所に置く。覚えていなければ、OS が決めた所から、作業領域に収まる所へ寄せる。
// 失敗しても、OS が決めた位置と大きさのまま開くだけなので、起動は続ける。
pub fn place(window: &Window) {
  let placement = read_placement(window.app_handle());
  if let Err(error) = place_at(window, placement) {
    log::warn!("cannot place the main window: {error}");
  }
}

fn place_at(window: &Window, placement: Option<WindowPlacement>) -> tauri::Result<()> {
  let frame = frame_size_of(window)?;
  // 画面が分からない環境（一部の Wayland）では、位置を直せない。
  let current_work_area = window.current_monitor()?.or(window.primary_monitor()?).map(|monitor| work_area_of(&monitor));
  let placed_bounds = match placement.and_then(|placement| placement.bounds) {
    Some(bounds) => {
      let work_areas: Vec<WorkArea> = window.available_monitors()?.iter().map(work_area_of).collect();
      let reachable_bounds = reachable_bounds(bounds, frame, &work_areas, current_work_area);
      set_bounds(window, reachable_bounds)?;
      reachable_bounds
    }
    None => {
      let bounds = bounds_of(window)?;
      let fitted_bounds = current_work_area.map_or(bounds, |work_area| fit_into(work_area, frame, bounds));
      if fitted_bounds != bounds {
        set_bounds(window, fitted_bounds)?;
      }
      fitted_bounds
    }
  };
  // Mac の最大化は、呼ぶたびに最大化と元の大きさが入れ替わる。作業領域いっぱいに置いたウィンドウは、それだけで最大化した
  // ことになっていて、呼ぶと逆に小さくなる。
  let is_maximized_by_size = cfg!(target_os = "macos") && current_work_area.is_some_and(|work_area| fills(work_area, frame, placed_bounds));
  if placement.is_some_and(|placement| placement.maximized) && !is_maximized_by_size {
    window.maximize()?;
  }
  Ok(())
}

// 覚えた位置と大きさのうち、今の画面で使えるもの。画面を外したり、小さい画面につなぎ替えたりして、はみ出すようになって
// いたら、いちばん多く重なる画面（どれにも重ならなければ、今の画面）に収める。
fn reachable_bounds(bounds: WindowBounds, frame: FrameSize, work_areas: &[WorkArea], current_work_area: Option<WorkArea>) -> WindowBounds {
  let overlapping = work_areas.iter().copied().filter(|area| overlap_size(*area, frame, bounds) > 0);
  let Some(work_area) = overlapping.max_by_key(|area| overlap_size(*area, frame, bounds)).or(current_work_area) else {
    return bounds;
  };
  if is_inside_except_side_borders(work_area, frame, bounds) { bounds } else { fit_into(work_area, frame, bounds) }
}

fn overlap_size(work_area: WorkArea, frame: FrameSize, bounds: WindowBounds) -> i64 {
  let overlap = |start: i32, length: i32, area_start: i32, area_length: i32| {
    ((start + length).min(area_start + area_length) - start.max(area_start)).max(0) as i64
  };
  overlap(bounds.x, bounds.width + frame.width, work_area.x, work_area.width)
    * overlap(bounds.y, bounds.height + frame.height, work_area.y, work_area.height)
}

// 左右と下の枠のほかは、作業領域に収まっているか。Windows の左右と下の枠はほとんどが透明で、画面の端に寄せた（スナップ
// した）ウィンドウは、その分だけ作業領域の外に出る。はみ出したと見て動かすと、端に寄せた形が崩れる。
fn is_inside_except_side_borders(work_area: WorkArea, frame: FrameSize, bounds: WindowBounds) -> bool {
  let side_border = frame.width / 2;
  bounds.x >= work_area.x - side_border
    && bounds.y >= work_area.y
    && bounds.x + bounds.width + frame.width <= work_area.x + work_area.width + side_border
    && bounds.y + bounds.height + frame.height <= work_area.y + work_area.height + side_border
}

// 最初のウィンドウを閉じるときと、ほかのウィンドウへ移ったときに覚える。移ったときにも覚えるのは、パソコンの電源を切った
// ときや、Windows で更新を入れるときは、終了の知らせ（remember_main_window を呼ぶ所）が来ないまま終わるため。
pub fn remember_on_leaving(window: &Window, event: &WindowEvent) {
  if window.label() == MAIN_WINDOW_LABEL && matches!(event, WindowEvent::CloseRequested { .. } | WindowEvent::Focused(false)) {
    remember(window);
  }
}

pub fn remember_main_window(app: &AppHandle) {
  if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
    remember(&window.as_ref().window());
  }
}

fn remember(window: &Window) {
  if !window.state::<WindowPlacementMemory>().enabled.load(Ordering::Relaxed) {
    return;
  }
  if let Err(error) = write_current_placement(window) {
    log::warn!("cannot remember the window placement: {error}");
  }
}

fn write_current_placement(window: &Window) -> tauri::Result<()> {
  // 最小化と全画面の間の位置と大きさは、次に開くときに使うものではない。
  if window.is_minimized()? || window.is_fullscreen()? {
    return Ok(());
  }
  let app = window.app_handle();
  let remembered = read_placement(app);
  let maximized = window.is_maximized()?;
  let bounds = if maximized { remembered.and_then(|placement| placement.bounds) } else { Some(bounds_of(window)?) };
  let placement = WindowPlacement { bounds, maximized };
  if remembered == Some(placement) {
    return Ok(());
  }
  let file = placement_file(app)?;
  if let Some(directory) = file.parent() {
    std::fs::create_dir_all(directory)?;
  }
  std::fs::write(file, serde_json::to_vec(&placement)?)?;
  Ok(())
}

// 覚えていないか、ファイルが読めなければ None。
fn read_placement(app: &AppHandle) -> Option<WindowPlacement> {
  let text = std::fs::read(placement_file(app).ok()?).ok()?;
  serde_json::from_slice(&text).ok()
}

fn placement_file(app: &AppHandle) -> tauri::Result<PathBuf> {
  Ok(app.path().app_config_dir()?.join(PLACEMENT_FILE_NAME))
}

#[cfg(test)]
mod tests {
  use super::*;

  const LAPTOP: WorkArea = WorkArea { x: 0, y: 0, width: 1920, height: 1032 };
  const EXTERNAL: WorkArea = WorkArea { x: 1920, y: 0, width: 2560, height: 1392 };
  const FRAME: FrameSize = FrameSize { width: 16, height: 39 };

  #[test]
  fn 二つ目の画面に置いたウィンドウは_同じ所に戻る() {
    let bounds = WindowBounds { x: 2400, y: 200, width: 1500, height: 1000 };
    assert_eq!(reachable_bounds(bounds, FRAME, &[LAPTOP, EXTERNAL], Some(LAPTOP)), bounds);
  }

  #[test]
  fn 二つ目の画面を外したら_残った画面に収まる大きさで開く() {
    let bounds = WindowBounds { x: 2400, y: 200, width: 2200, height: 1300 };
    assert_eq!(reachable_bounds(bounds, FRAME, &[LAPTOP], Some(LAPTOP)), WindowBounds { x: 0, y: 0, width: 1904, height: 993 });
  }

  #[test]
  fn 画面の左半分に寄せたウィンドウは_枠が画面の外に出たまま戻る() {
    let bounds = WindowBounds { x: -8, y: 0, width: 960, height: 1001 };
    assert_eq!(reachable_bounds(bounds, FRAME, &[LAPTOP], Some(LAPTOP)), bounds);
  }

  #[test]
  fn 二つの画面にまたがるウィンドウは_多く重なる画面に収める() {
    let bounds = WindowBounds { x: 1800, y: 100, width: 1200, height: 800 };
    assert_eq!(reachable_bounds(bounds, FRAME, &[LAPTOP, EXTERNAL], Some(LAPTOP)), WindowBounds { x: 1920, ..bounds });
  }
}
