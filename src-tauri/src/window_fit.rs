// 最初のウィンドウが、画面の作業領域（タスクバーなどを除いた所）より大きいときに、収まる大きさに縮めて作業領域の中央に置く。
// ウィンドウの大きさ（tauri.conf.json の 1280x820）は表示の倍率を掛ける前の大きさなので、倍率 150% の 1920x1080 の画面では
// 作業領域より高くなり、左の列の下端（同期の状態と設定のボタン）がタスクバーに隠れる。

use tauri::{PhysicalPosition, PhysicalSize, Runtime, WebviewWindow};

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
  if fitted_inner_size == inner_size {
    return;
  }
  let centered_position = PhysicalPosition::new(
    work_area.position.x + (work_area.size.width.saturating_sub(fitted_inner_size.width + frame_width) / 2) as i32,
    work_area.position.y + (work_area.size.height.saturating_sub(fitted_inner_size.height + frame_height) / 2) as i32,
  );
  // 失敗しても、元の大きさのまま開くだけなので、起動は続ける。
  let _ = window.set_size(fitted_inner_size);
  let _ = window.set_position(centered_position);
}
