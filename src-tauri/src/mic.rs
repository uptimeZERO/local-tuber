use crate::audio::Input;
use cpal::{
    traits::{DeviceTrait, HostTrait, StreamTrait},
    FromSample, Sample, SampleFormat as F,
};
use crossbeam_channel::{bounded, Receiver, Sender, TrySendError};
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};

type Level = (Instant, f32);
const MAX_AGE: Duration = Duration::from_millis(60);

// Keep a short burst of peaks, but never let a stalled worker displace fresh speech.
struct Producer {
    tx: Sender<Level>,
    oldest: Receiver<Level>,
}
impl Producer {
    fn new() -> (Self, Receiver<Level>) {
        let (tx, levels) = bounded(8);
        (
            Self {
                tx,
                oldest: levels.clone(),
            },
            levels,
        )
    }
    fn push(&self, sample: Level) {
        if let Err(TrySendError::Full(value)) = self.tx.try_send(sample) {
            let _ = self.oldest.try_recv();
            let _ = self.tx.try_send(value);
        }
    }
}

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
    levels: Receiver<Level>,
    failed: Arc<AtomicBool>,
    last: Instant,
}
impl<S> Mic<S> {
    pub fn discard(&mut self) {
        while self.levels.try_recv().is_ok() {}
    }
    pub fn poll(&mut self) -> Result<Option<(Instant, f32)>, &'static str> {
        // A callback wakes this wait immediately. The timeout only bounds how long
        // an otherwise silent device can delay commands and the watchdog.
        let sample = match self.levels.recv_timeout(Duration::from_millis(10)) {
            Ok(sample) => Some(sample),
            Err(crossbeam_channel::RecvTimeoutError::Timeout) => None,
            Err(crossbeam_channel::RecvTimeoutError::Disconnected) => {
                return Err("Microphone disconnected. Reconnect it and retry.");
            }
        };
        if let Some((at, _)) = sample {
            self.last = at
        }
        if self.failed.load(Ordering::Acquire) || self.last.elapsed().as_secs() >= 2 {
            return Err("Microphone stopped. Check the device and system permissions, then retry.");
        }
        Ok(sample.filter(|(at, _)| at.elapsed() < MAX_AGE))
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
        let (producer, levels) = Producer::new();
        let failed = Arc::new(AtomicBool::new(false));
        let flag = failed.clone();
        let stream = device.build_input_stream_raw(
            &config.config(),
            config.sample_format(),
            move |data, _| {
                if let Some(level) = read(data) {
                    producer.push((Instant::now(), level));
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
        let (tx, levels) = bounded(2);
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
    fn backlog_keeps_newest_and_skips_stale_peaks() {
        let (producer, levels) = Producer::new();
        let old = Instant::now() - Duration::from_millis(300);
        for _ in 0..100 {
            producer.push((old, 1.))
        }
        producer.push((Instant::now(), 0.25));
        let mut mic = Mic {
            _stream: (),
            levels,
            failed: Arc::new(AtomicBool::new(false)),
            last: Instant::now(),
        };
        while mic.levels.len() > 1 {
            assert!(mic.poll().unwrap().is_none())
        }
        assert_eq!(mic.poll().unwrap().unwrap().1, 0.25);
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
    let mut ages = Vec::new();
    while now.elapsed().as_secs() < 1 {
        if let Some((at, v)) = capture.poll().unwrap() {
            assert!((0.0..=1.0).contains(&v));
            ages.push(at.elapsed().as_micros());
        }
    }
    ages.sort_unstable();
    let n = ages.len();
    assert!(n > 1);
    println!(
        "{n} windows, callback-to-worker delay in microseconds: median {}, p95 {}, max {}",
        ages[n / 2],
        ages[n * 95 / 100],
        ages[n - 1]
    );
}
