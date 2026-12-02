// 最初のウィンドウを、画面の作業領域（タスクバーなどを除いた所）に収める。
//   大きさ: 作業領域より大きければ、収まる大きさに縮めて、作業領域の中央に置く。ウィンドウの大きさ（tauri.conf.json の
//           1280x820）は表示の倍率を掛ける前の大きさなので、倍率 150% の 1920x1080 の画面では作業領域より高くなる。
//   位置:   大きさは収まっていても、OS が決めた位置（Windows は起動のたびに少しずつ右下へずらす）で下や右へはみ出して
//           いれば、作業領域の中へ寄せる。
// どちらも、はみ出すと左の列の下端（同期の状態と設定のボタン）がタスクバーに隠れる。

use tauri::{PhysicalPosition, PhysicalRect, PhysicalSize, Runtime, WebviewWindow};

pub fn fit_into_work_area<R: Runtime>(window: &WebviewWindow<R>) {
  // 画面が分からない環境（一部の Wayland）では、何もしない。
  let (Ok(Some(monitor)), Ok(outer_size), Ok(inner_size)) = (window.current_monitor(), window.outer_size(), window.inner_size()) else {
    return;
  };
  let work_area = monitor.work_area();
  // 枠（タイトルバーなど）の分。起動の直後は、枠を含めた大きさがまだ 0 のことがある（GTK）。そのときは枠を 0 として見る。
  let frame_width = outer_size.width.saturating_sub(inner_size.width);
  let frame_height = outer_size.height.saturating_sub(inner_size.height);
  let fitted_inner_size = PhysicalSize::new(
    inner_size.width.min(work_area.size.width.saturating_sub(frame_width)),
    inner_size.height.min(work_area.size.height.saturating_sub(frame_height)),
  );
  let fitted_outer_size = PhysicalSize::new(fitted_inner_size.width + frame_width, fitted_inner_size.height + frame_height);
  // 失敗しても、元の大きさ・位置のまま開くだけなので、起動は続ける。
  if fitted_inner_size != inner_size {
    let _ = window.set_size(fitted_inner_size);
    let _ = window.set_position(PhysicalPosition::new(
      work_area.position.x + ((work_area.size.width - fitted_outer_size.width) / 2) as i32,
      work_area.position.y + ((work_area.size.height - fitted_outer_size.height) / 2) as i32,
    ));
    return;
  }
  let Ok(position) = window.outer_position() else {
    return;
  };
  let position_inside_work_area = position_inside(work_area, fitted_outer_size, position);
  if position_inside_work_area != position {
    let _ = window.set_position(position_inside_work_area);
  }
}

// 大きさ size のウィンドウが作業領域からはみ出さない、position にいちばん近い位置。size は作業領域に収まる大きさ。
fn position_inside(work_area: &PhysicalRect<i32, u32>, size: PhysicalSize<u32>, position: PhysicalPosition<i32>) -> PhysicalPosition<i32> {
  let rightmost_x = work_area.position.x + (work_area.size.width - size.width) as i32;
  let lowest_y = work_area.position.y + (work_area.size.height - size.height) as i32;
  PhysicalPosition::new(position.x.clamp(work_area.position.x, rightmost_x), position.y.clamp(work_area.position.y, lowest_y))
}

#[cfg(test)]
mod tests {
  use super::*;

  fn work_area() -> PhysicalRect<i32, u32> {
    PhysicalRect { position: PhysicalPosition::new(0, 0), size: PhysicalSize::new(1920, 1032) }
  }

  #[test]
  fn 下へはみ出す位置は_下端が作業領域に収まる所まで上げる() {
    let moved = position_inside(&work_area(), PhysicalSize::new(1296, 859), PhysicalPosition::new(208, 221));
    assert_eq!(moved, PhysicalPosition::new(208, 173));
  }

  #[test]
  fn 収まっている位置は_動かさない() {
    let position = PhysicalPosition::new(26, 26);
    assert_eq!(position_inside(&work_area(), PhysicalSize::new(1296, 859), position), position);
  }
}
