// ウィンドウの位置と大きさを、読む・変える・画面の作業領域（タスクバーなどを除いた所）に収める。
//
// 単位は、複数の画面をまたいで 1 つにつながる座標にそろえる。Windows では画素、ほかの OS では表示の倍率を掛ける前の
// 大きさ。ほかの OS で画素を使うと、倍率の違う画面へ移したときに、位置と大きさが倍率の分だけずれる。

use serde::{Deserialize, Serialize};
use tauri::{LogicalPosition, LogicalSize, Monitor, PhysicalPosition, PhysicalSize, Position, Size, Window};

// ウィンドウの位置と大きさ。x と y は枠（タイトルバーなど）を含めた左上、width と height は枠を除いた中身の大きさ。
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct WindowBounds {
  pub x: i32,
  pub y: i32,
  pub width: i32,
  pub height: i32,
}

// 枠の幅と高さ（左右と上下を、それぞれ足したもの）。
#[derive(Clone, Copy, Debug)]
pub struct FrameSize {
  pub width: i32,
  pub height: i32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct WorkArea {
  pub x: i32,
  pub y: i32,
  pub width: i32,
  pub height: i32,
}

// 画素の長さを、このファイルの単位に直すときに割る数。
fn pixels_per_unit(scale_factor: f64) -> f64 {
  if cfg!(windows) { 1.0 } else { scale_factor }
}

fn to_units(pixels: impl Into<f64>, scale_factor: f64) -> i32 {
  (pixels.into() / pixels_per_unit(scale_factor)).round() as i32
}

pub fn work_area_of(monitor: &Monitor) -> WorkArea {
  let (area, scale_factor) = (monitor.work_area(), monitor.scale_factor());
  WorkArea {
    x: to_units(area.position.x, scale_factor),
    y: to_units(area.position.y, scale_factor),
    width: to_units(area.size.width, scale_factor),
    height: to_units(area.size.height, scale_factor),
  }
}

// ウィンドウのある画面の作業領域。画面が分からない環境（一部の Wayland）では None。
pub fn current_work_area_of(window: &Window) -> tauri::Result<Option<WorkArea>> {
  Ok(window.current_monitor()?.or(window.primary_monitor()?).map(|monitor| work_area_of(&monitor)))
}

pub fn bounds_of(window: &Window) -> tauri::Result<WindowBounds> {
  let (position, scale_factor, (width, height)) = (window.outer_position()?, window.scale_factor()?, content_size_of(window)?);
  Ok(WindowBounds { x: to_units(position.x, scale_factor), y: to_units(position.y, scale_factor), width, height })
}

// set_bounds に渡すと、今と同じ大きさになる幅と高さ。Wayland では、枠と影をアプリが自分で描くので、Tauri の inner_size には
// その分も入っている。それを覚えると、開き直すたびにウィンドウが大きくなるので、GTK に聞く。
#[cfg(target_os = "linux")]
fn content_size_of(window: &Window) -> tauri::Result<(i32, i32)> {
  use gtk::prelude::GtkWindowExt;
  Ok(window.gtk_window()?.size())
}

#[cfg(not(target_os = "linux"))]
fn content_size_of(window: &Window) -> tauri::Result<(i32, i32)> {
  let (size, scale_factor) = (window.inner_size()?, window.scale_factor()?);
  Ok((to_units(size.width, scale_factor), to_units(size.height, scale_factor)))
}

// 起動の直後は、枠を含めた大きさがまだ 0 のことがある（GTK）。そのときは枠を 0 として見る。
pub fn frame_size_of(window: &Window) -> tauri::Result<FrameSize> {
  let (outer_size, inner_size, scale_factor) = (window.outer_size()?, window.inner_size()?, window.scale_factor()?);
  Ok(FrameSize {
    width: to_units(outer_size.width.saturating_sub(inner_size.width), scale_factor),
    height: to_units(outer_size.height.saturating_sub(inner_size.height), scale_factor),
  })
}

// 位置を先に変える。Windows は、倍率の違う画面へ移すときにウィンドウの大きさを変えるので、大きさはそのあとで決める。
pub fn set_bounds(window: &Window, bounds: WindowBounds) -> tauri::Result<()> {
  let (position, size): (Position, Size) = if cfg!(windows) {
    (PhysicalPosition::new(bounds.x, bounds.y).into(), PhysicalSize::new(bounds.width as u32, bounds.height as u32).into())
  } else {
    (LogicalPosition::new(bounds.x, bounds.y).into(), LogicalSize::new(bounds.width, bounds.height).into())
  };
  window.set_position(position)?;
  window.set_size(size)
}

// 作ったばかりのウィンドウを、OS が決めた所から、作業領域に収まる所へ寄せる。寄せたあとの位置と大きさを返す。
pub fn fit_into_current_screen(window: &Window) -> tauri::Result<WindowBounds> {
  let (bounds, frame) = (bounds_of(window)?, frame_size_of(window)?);
  let fitted_bounds = current_work_area_of(window)?.map_or(bounds, |work_area| fit_into(work_area, frame, bounds));
  if fitted_bounds != bounds {
    set_bounds(window, fitted_bounds)?;
  }
  Ok(fitted_bounds)
}

// 枠まで含めて、作業領域いっぱいに広がっているか。
pub fn fills(work_area: WorkArea, frame: FrameSize, bounds: WindowBounds) -> bool {
  bounds.width + frame.width == work_area.width && bounds.height + frame.height == work_area.height
}

// 作業領域より大きければ、収まる大きさに縮めて中央に置く。大きさが収まっていれば、はみ出さない所まで寄せる。
// はみ出したままだと、左の列の下端（同期の状態と設定のボタン）がタスクバーに隠れる。
pub fn fit_into(work_area: WorkArea, frame: FrameSize, bounds: WindowBounds) -> WindowBounds {
  let width = bounds.width.min(work_area.width - frame.width);
  let height = bounds.height.min(work_area.height - frame.height);
  let spare_width = work_area.width - frame.width - width;
  let spare_height = work_area.height - frame.height - height;
  if (width, height) != (bounds.width, bounds.height) {
    return WindowBounds { x: work_area.x + spare_width / 2, y: work_area.y + spare_height / 2, width, height };
  }
  WindowBounds { x: bounds.x.clamp(work_area.x, work_area.x + spare_width), y: bounds.y.clamp(work_area.y, work_area.y + spare_height), width, height }
}

#[cfg(test)]
mod tests {
  use super::*;

  const WORK_AREA: WorkArea = WorkArea { x: 0, y: 0, width: 1920, height: 1032 };
  const FRAME: FrameSize = FrameSize { width: 16, height: 39 };

  #[test]
  fn 下へはみ出す位置は_下端が作業領域に収まる所まで上げる() {
    let bounds = WindowBounds { x: 208, y: 221, width: 1280, height: 820 };
    assert_eq!(fit_into(WORK_AREA, FRAME, bounds), WindowBounds { y: 173, ..bounds });
  }

  #[test]
  fn 収まっている位置は_動かさない() {
    let bounds = WindowBounds { x: 26, y: 26, width: 1280, height: 820 };
    assert_eq!(fit_into(WORK_AREA, FRAME, bounds), bounds);
  }

  #[test]
  fn 作業領域より高いウィンドウは_収まる高さに縮めて中央に置く() {
    let bounds = WindowBounds { x: 26, y: 26, width: 1280, height: 1230 };
    assert_eq!(fit_into(WORK_AREA, FRAME, bounds), WindowBounds { x: 312, y: 0, width: 1280, height: 993 });
  }
}
