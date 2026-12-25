use crate::audio::Input;
use cpal::{
    traits::{DeviceTrait, HostTrait, StreamTrait},
    FromSample, Sample, SampleFormat as F,
};
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    time::Instant,
};
use tokio::sync::mpsc;

fn devices() -> Result<impl Iterator<Item = (Input, cpal::Device)>, &'static str> {
    let list = cpal::default_host()
        .input_devices()
        .map_err(|_| "Cannot list microphones. Check system audio settings and refresh.")?;
    Ok(list.filter_map(|d| {
        let id = d.id().ok()?.to_string();
        let name = d.description().ok()?.name().to_owned();
        Some((Input { id, name }, d))
    }))
}
pub fn list() -> Result<Vec<Input>, &'static str> {
    Ok(devices()?.map(|(input, _)| input).collect())
}

fn peak<T: Sample>(samples: &[T]) -> Option<f32>
where
    f32: FromSample<T>,
{
    samples
        .iter()
        .map(|&s| s.to_sample::<f32>().abs())
        .filter(|s| s.is_finite())
        .reduce(f32::max)
        .map(|x| x.min(1.))
}
type Convert = fn(&cpal::Data) -> Option<f32>;
fn convert<T: cpal::SizedSample>(data: &cpal::Data) -> Option<f32>
where
    f32: FromSample<T>,
{
    peak(data.as_slice::<T>()?)
}
fn converter(format: F) -> Option<Convert> {
    Some(match format {
        F::I8 => convert::<i8>,
        F::I16 => convert::<i16>,
        F::I24 => convert::<cpal::I24>,
        F::I32 => convert::<i32>,
        F::I64 => convert::<i64>,
        F::U8 => convert::<u8>,
        F::U16 => convert::<u16>,
        F::U24 => convert::<cpal::U24>,
        F::U32 => convert::<u32>,
        F::U64 => convert::<u64>,
        F::F32 => convert::<f32>,
        F::F64 => convert::<f64>,
        _ => return None,
    })
}

pub struct Mic<S = cpal::Stream> {
    _stream: S,
    levels: mpsc::Receiver<(Instant, f32)>,
    failed: Arc<AtomicBool>,
    last: Instant,
}
impl<S> Mic<S> {
    pub fn discard(&mut self) {
        while self.levels.try_recv().is_ok() {}
    }
    pub fn poll(&mut self) -> Result<Option<(Instant, f32)>, &'static str> {
        let sample = self.levels.try_recv().ok();
        if let Some((at, _)) = sample {
            self.last = at
        }
        if self.failed.load(Ordering::Acquire) || self.last.elapsed().as_secs() >= 2 {
            return Err("Microphone stopped. Check the device and system permissions, then retry.");
        }
        Ok(sample)
    }
}
impl Mic {
    pub fn open(id: &str) -> Result<Self, &'static str> {
        let (_, device) = devices()?
            .find(|(input, _)| input.id == id)
            .ok_or("Microphone unavailable. Reconnect it and retry or choose another input.")?;
        let config = device
            .default_input_config()
            .map_err(|_| "Cannot read device format. Check microphone access and retry.")?;
        let read = converter(config.sample_format())
            .ok_or("Unsupported sample format. Choose another input.")?;
        // A fresh queue belongs to this stream only. A slow reader cannot block capture.
        let (tx, levels) = mpsc::channel(32);
        let failed = Arc::new(AtomicBool::new(false));
        let flag = failed.clone();
        let stream = device.build_input_stream_raw(
            &config.config(),
            config.sample_format(),
            move |data, _| {
                if let Some(level) = read(data) {
                    let _ = tx.try_send((Instant::now(), level));
                }
            },
            move |_| flag.store(true, Ordering::Release),
            None,
        ).map_err(|_| {
            "Cannot open microphone. Allow microphone access in system privacy settings, close exclusive audio apps and retry."
        })?;
        stream
            .play()
            .map_err(|_| "Cannot start microphone. Check device access and retry.")?;
        Ok(Self {
            _stream: stream,
            levels,
            failed,
            last: Instant::now(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mute_discards_queued_levels_and_device_loss_wins_over_samples() {
        let (tx, levels) = mpsc::channel(2);
        let failed = Arc::new(AtomicBool::new(false));
        let mut mic = Mic {
            _stream: (),
            levels,
            failed: failed.clone(),
            last: Instant::now(),
        };
        tx.try_send((Instant::now(), 1.)).unwrap();
        mic.discard();
        assert!(mic.poll().unwrap().is_none());
        tx.try_send((Instant::now(), 1.)).unwrap();
        failed.store(true, Ordering::Release);
        assert!(mic.poll().is_err());
        drop(mic);
        assert!(tx.try_send((Instant::now(), 1.)).is_err());
    }
    #[test]
    fn sample_formats() {
        assert_eq!(peak(&[0i16, -16384, 1, 20]), Some(0.5));
        assert_eq!(peak(&[128u8, 192]), Some(0.5));
        assert_eq!(peak(&[0f32, -0.75, 0.1, f32::NAN]), Some(0.75));
        assert_eq!(peak(&[f64::INFINITY]), None);
        assert_eq!(peak(&[-2f64]), Some(1.));
    }
}

#[test]
#[ignore = "opens the explicitly named microphone for one second"]
fn live_input() {
    let wanted = std::env::var("TUBER_INPUT").unwrap();
    let devices = list().unwrap();
    let matching: Vec<_> = devices
        .iter()
        .filter(|d| d.name.to_lowercase().contains(&wanted.to_lowercase()))
        .collect();
    assert_eq!(matching.len(), 1);
    let mut capture = Mic::open(&matching[0].id).unwrap();
    let now = Instant::now();
    let mut count = 0;
    while now.elapsed().as_secs() < 1 {
        if let Some((_, v)) = capture.poll().unwrap() {
            assert!((0.0..=1.0).contains(&v));
            count += 1
        }
        std::thread::sleep(std::time::Duration::from_millis(2));
    }
    assert!(count > 1);
    println!("Received {count} peak windows");
}
