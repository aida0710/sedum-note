#[cfg(desktop)]
mod main_window;
#[cfg(desktop)]
mod mcp_gateway;
#[cfg(desktop)]
mod note_window;
#[cfg(desktop)]
mod printing;
#[cfg(desktop)]
mod relaunch;
#[cfg(any(target_os = "windows", target_os = "macos"))]
mod resident;
#[cfg(all(desktop, feature = "update-rehearsal"))]
mod update_rehearsal;
#[cfg(desktop)]
mod window_bounds;
#[cfg(desktop)]
mod window_placement;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let builder = tauri::Builder::default();
  // もう一度起動されたら、2 つ目は開かずに、動いているアプリのウィンドウを前に出す。2 つ動くと、片方で作ったメモが、もう片方の
  // 一覧に出ない。2 つ目がほかの準備を始める前に終わるよう、最初に組み込む。Mac では、OS が 2 つ目を起動しない（下の Reopen）。
  #[cfg(any(target_os = "windows", target_os = "linux"))]
  let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _arguments, _working_directory| main_window::show_main_window(app)));
  // 最初のウィンドウの位置と大きさを覚える。
  #[cfg(desktop)]
  let builder = builder
    .manage(main_window::MainWindowOpening::default())
    .manage(window_placement::WindowPlacementMemory::default())
    .on_window_event(window_placement::remember_on_leaving);
  // 画面から呼ぶコマンドは、デスクトップにだけある（MCP の窓口、印刷、更新のあとの再起動、メモの別のウィンドウ、ウィンドウの位置の記憶）。Android のアプリは、
  // 裏に回ると止められるので窓口を開けず、印刷の画面を出す手段も無く、自分を更新しない。常駐は、Windows と Mac にだけある。
  #[cfg(all(desktop, not(any(target_os = "windows", target_os = "macos"))))]
  let builder = builder.manage(mcp_gateway::McpGatewayState::default()).invoke_handler(tauri::generate_handler![
    mcp_gateway::mcp_start,
    mcp_gateway::mcp_stop,
    mcp_gateway::mcp_set_clients,
    mcp_gateway::mcp_take_request_body,
    mcp_gateway::mcp_respond,
    note_window::show_note_window,
    printing::print_window,
    relaunch::relaunch_app,
    window_placement::set_remember_window_placement
  ]);
  #[cfg(any(target_os = "windows", target_os = "macos"))]
  let builder = builder
    .manage(mcp_gateway::McpGatewayState::default())
    .manage(resident::ResidentState::default())
    .on_window_event(resident::hide_instead_of_closing)
    .invoke_handler(tauri::generate_handler![
      mcp_gateway::mcp_start,
      mcp_gateway::mcp_stop,
      mcp_gateway::mcp_set_clients,
      mcp_gateway::mcp_take_request_body,
      mcp_gateway::mcp_respond,
      note_window::show_note_window,
      printing::print_window,
      relaunch::relaunch_app,
      resident::set_resident,
      window_placement::set_remember_window_placement
    ]);
  let app = builder
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_http::init())
    .plugin(tauri_plugin_notification::init())
    .setup(|app| {
      // アプリが自分を更新できるのはデスクトップだけ。Android は、更新を知らせてリリースのページを開く。
      #[cfg(desktop)]
      {
        app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
        if let Some(window) = tauri::Manager::get_webview_window(app, main_window::MAIN_WINDOW_LABEL) {
          main_window::place_and_show(&window);
        }
      }
      #[cfg(all(desktop, feature = "update-rehearsal"))]
      update_rehearsal::run(app.handle().clone());
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application");
  app.run(|_app, _event| {
    #[cfg(desktop)]
    if let tauri::RunEvent::Exit = _event {
      window_placement::remember_main_window(_app);
    }
    // Mac では、最初のウィンドウを閉じるか隠している間に Dock のアイコンを押されたら、最初のウィンドウを出す。メモを別に開いた
    // ウィンドウが残っていても出す（ほかに、最初のウィンドウを開き直す手段が無い）。
    #[cfg(target_os = "macos")]
    if let tauri::RunEvent::Reopen { has_visible_windows, .. } = _event {
      if !has_visible_windows || main_window::is_closed_or_hidden(_app) {
        main_window::show_main_window(_app);
      }
    }
  });
}
