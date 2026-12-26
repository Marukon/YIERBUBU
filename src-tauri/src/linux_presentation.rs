use std::{cell::RefCell, sync::Mutex};

use gtk::{
    cairo::{Context, Format, ImageSurface, Operator},
    glib::prelude::*,
    prelude::WidgetExt,
};
use tauri::{
    ipc::{InvokeBody, Request},
    WebviewWindow,
};
use webkit2gtk::WebViewExt;

// Cairo owns the buffer until the last surface reference drops. Retain one
// spare for the next IPC frame instead of cloning a full RGBA frame each time.
static SPARE: Mutex<Vec<u8>> = Mutex::new(Vec::new());

struct Pixels(Vec<u8>);

impl AsMut<[u8]> for Pixels {
    fn as_mut(&mut self) -> &mut [u8] {
        &mut self.0
    }
}

impl Drop for Pixels {
    fn drop(&mut self) {
        self.0.clear();
        *SPARE.lock().unwrap_or_else(|e| e.into_inner()) = std::mem::take(&mut self.0);
    }
}

struct Frame {
    surface: ImageSurface,
    opacity: f64,
}

thread_local! {
    // Cairo surfaces belong to the GTK thread. Only validated pixel bytes
    // cross the IPC boundary.
    static FRAME: RefCell<Option<Frame>> = const { RefCell::new(None) };
}

pub fn install(window: &WebviewWindow, use_native_frames: bool) -> tauri::Result<()> {
    window.with_webview(move |view| {
        let view = view.inner();
        if let Some(settings) = WebViewExt::settings(&view) {
            // WebKitGTK's accelerated canvas can drop filled paths on virtual GPUs.
            // The runtime property is available from WebKitGTK 2.46 onward.
            if settings.find_property("enable-2d-canvas-acceleration").is_some() {
                settings.set_property("enable-2d-canvas-acceleration", false);
            }
        }
        if !use_native_frames {
            return;
        }
        view.connect_local("draw", true, |values| {
            let widget = values[0].get::<gtk::Widget>().expect("GTK draw widget");
            let context = values[1].get::<Context>().expect("GTK draw context");
            FRAME.with_borrow(|frame| {
                if let Some(frame) = frame {
                    let _ = frame.paint(
                        &context,
                        widget.allocated_width(),
                        widget.allocated_height(),
                    );
                }
            });
            Some(false.to_value())
        });
    })
}

impl Frame {
    fn paint(&self, context: &Context, width: i32, height: i32) -> Result<(), gtk::cairo::Error> {
        context.save()?;
        let result = (|| {
            // Zero alpha must erase old pixels, even for a translucent pet.
            context.set_operator(Operator::Clear);
            context.paint()?;
            context.set_operator(Operator::Over);
            // A zero-sized allocation would make the scale matrix singular.
            if width <= 0 || height <= 0 {
                return Ok(());
            }
            context.scale(
                f64::from(width) / f64::from(self.surface.width()),
                f64::from(height) / f64::from(self.surface.height()),
            );
            context.set_source_surface(&self.surface, 0., 0.)?;
            context.paint_with_alpha(self.opacity)
        })();
        result.and(context.restore())
    }
}

#[tauri::command]
pub fn present_pet_frame(window: WebviewWindow, request: Request<'_>) -> Result<(), String> {
    if window.label() != "main" || crate::pet_input::linux::is_wayland() {
        return Err("桌宠原生帧仅支持 X11 主窗口".into());
    }
    let InvokeBody::Raw(data) = request.body() else {
        return Err("缺少原始帧数据".into());
    };
    let frame = if data.is_empty() {
        None
    } else {
        let [w0, w1, w2, w3, h0, h1, h2, h3, opacity, pixels @ ..] = data.as_slice() else {
            return Err("桌宠帧头不完整".into());
        };
        let width = u32::from_le_bytes([*w0, *w1, *w2, *w3]);
        let height = u32::from_le_bytes([*h0, *h1, *h2, *h3]);
        if !(1..=2048).contains(&width)
            || !(1..=2048).contains(&height)
            || pixels.len() != (width * height * 4) as usize
            || *opacity > 100
        {
            return Err("桌宠帧尺寸或透明度无效".into());
        }

        let mut output = std::mem::take(&mut *SPARE.lock().unwrap_or_else(|e| e.into_inner()));
        output.reserve(pixels.len());
        for rgba in pixels.chunks_exact(4) {
            let [r, g, b, a] = [rgba[0], rgba[1], rgba[2], rgba[3]];
            let premultiply = |channel| (u32::from(channel) * u32::from(a) + 127) / 255;
            let argb =
                u32::from(a) << 24 | premultiply(r) << 16 | premultiply(g) << 8 | premultiply(b);
            output.extend_from_slice(&argb.to_ne_bytes());
        }
        Some((
            width as i32,
            height as i32,
            f64::from(*opacity) / 100.,
            Pixels(output),
        ))
    };

    window
        .with_webview(move |view| {
            let frame = frame.and_then(|(width, height, opacity, pixels)| {
                let surface =
                    ImageSurface::create_for_data(pixels, Format::ARgb32, width, height, width * 4);
                surface.ok().map(|surface| Frame { surface, opacity })
            });
            FRAME.replace(frame);
            view.inner().queue_draw();
        })
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paint_erases_old_pixels_and_preserves_translucency() {
        let frame = Frame {
            surface: ImageSurface::create_for_data(
                [0u32, 0xff0000ff]
                    .into_iter()
                    .flat_map(u32::to_ne_bytes)
                    .collect::<Vec<_>>(),
                Format::ARgb32,
                2,
                1,
                8,
            )
            .unwrap(),
            opacity: 0.5,
        };
        let mut target = ImageSurface::create(Format::ARgb32, 2, 1).unwrap();
        {
            let context = Context::new(&target).unwrap();
            context.set_source_rgb(1., 0., 0.);
            context.paint().unwrap();
            frame.paint(&context, 2, 1).unwrap();
        }
        let data = target.data().unwrap();
        assert_eq!(u32::from_ne_bytes(data[..4].try_into().unwrap()), 0);
        assert_eq!(
            u32::from_ne_bytes(data[4..8].try_into().unwrap()),
            0x80000080
        );
    }
}
