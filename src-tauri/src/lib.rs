use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        // Keep the WebView2 surface glued to the window. If it ever stays at its
        // initial size/offset, clicks hit the wrong element and inputs look frozen.
        .on_window_event(|window, event| {
            use tauri::WindowEvent;
            if matches!(event, WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. }) {
                if let (Ok(size), Some(ww)) = (window.inner_size(), window.app_handle().get_webview_window(window.label())) {
                    let wv: &tauri::Webview = ww.as_ref();
                    let _ = wv.set_position(tauri::PhysicalPosition::new(0, 0));
                    let _ = wv.set_size(size);
                }
            }
        })
        .setup(|app| {
            // Windows: WebView2's built-in password autosave / autofill engine
            // can hang the page the moment a <input type="password"> gets
            // focus (seen on http://tauri.localhost). Turn both off.
            #[cfg(windows)]
            {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.with_webview(|wv| unsafe {
                        use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings4;
                        use windows_core::Interface;
                        if let Ok(core) = wv.controller().CoreWebView2() {
                            if let Ok(settings) = core.Settings() {
                                if let Ok(s4) = settings.cast::<ICoreWebView2Settings4>() {
                                    let _ = s4.SetIsPasswordAutosaveEnabled(false);
                                    let _ = s4.SetIsGeneralAutofillEnabled(false);
                                }
                            }
                        }
                    });
                }
            }

            #[cfg(debug_assertions)]
            {
                if let Some(window) = app.get_webview_window("main") {
                    window.open_devtools();
                }
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running SmartDev desktop application");
}
