use super::*;
use crate::library::{filename, validate, MAX_BYTES};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use zip::{write::SimpleFileOptions, ZipArchive, ZipWriter};

const JSON_LIMIT: u64 = 16 * 1024 * 1024;
fn limited(mut input: impl Read) -> Result<Vec<u8>> {
    let mut data = Vec::new();
    (&mut input).take(JSON_LIMIT + 1).read_to_end(&mut data)?;
    ensure!(
        data.len() as u64 <= JSON_LIMIT,
        "Settings file exceeds 16 MiB."
    );
    Ok(data)
}
fn regular(path: &Path) -> Result<fs::File> {
    ensure!(
        fs::symlink_metadata(path)?.is_file(),
        "Expected a regular file."
    );
    Ok(fs::File::open(path)?)
}
pub(super) fn read<T: serde::de::DeserializeOwned + Default>(root: &Path, name: &str) -> Result<T> {
    let path = root.join(name);
    if !path.try_exists()? {
        return Ok(T::default());
    }
    serde_json::from_slice(&limited(regular(&path)?)?).with_context(|| format!("Invalid {name}"))
}
fn media(root: &Path, file: &str) -> Result<fs::File> {
    let dir = root.join("media");
    ensure!(
        fs::symlink_metadata(&dir)?.is_dir(),
        "Invalid artwork folder."
    );
    let input = regular(&dir.join(file)).with_context(|| format!("Cannot read artwork {file}"))?;
    ensure!(
        input.metadata()?.len() <= MAX_BYTES,
        "Artwork exceeds 256 MiB."
    );
    Ok(input)
}
fn files(book: &Book) -> std::collections::BTreeSet<&str> {
    book.registered().filter_map(|s| filename(s)).collect()
}
pub(super) fn folder(root: &Path) -> Result<Manifest> {
    let data = limited(
        regular(&root.join("presets.json"))
            .context("Choose a Local Tuber data folder containing presets.json.")?,
    )?;
    let book = Book::load(&data).context("Unsupported preset data.")?;
    let windows: crate::lifecycle::Windows = read(root, "windows.json")?;
    let config: crate::control::Config = read(root, "integrations.json")?;
    let mut manifest = Manifest {
        format: 1,
        book,
        audio: read(root, "audio.json")?,
        scale: windows.scale.unwrap_or(100),
        clients: config.permissions(),
    };
    manifest.check()?;
    Ok(manifest)
}

pub(super) fn export(root: &Path, dest: &Path) -> Result<()> {
    let manifest = folder(root)?;
    let data = serde_json::to_vec(&manifest)?;
    ensure!(data.len() as u64 <= JSON_LIMIT, "Settings exceed 16 MiB.");
    let mut temp =
        tempfile::NamedTempFile::new_in(dest.parent().context("Choose a destination folder.")?)?;
    let mut zip = ZipWriter::new(temp.as_file_mut());
    let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    zip.start_file("manifest.json", options)?;
    zip.write_all(&data)?;
    for file in files(&manifest.book) {
        let mut input = media(root, file)?;
        let (ext, _) = validate(&root.join("media").join(file)).map_err(anyhow::Error::msg)?;
        ensure!(
            file.ends_with(&format!(".{ext}")),
            "Artwork type does not match filename."
        );
        zip.start_file(format!("media/{file}"), options)?;
        std::io::copy(&mut input, &mut zip)?;
    }
    zip.finish()?.sync_all()?;
    temp.persist(dest)?;
    Ok(())
}

fn digest(path: &Path) -> Result<[u8; 32]> {
    let mut h = Sha256::new();
    std::io::copy(&mut regular(path)?, &mut h)?;
    Ok(h.finalize().into())
}

pub(super) fn stage(
    root: &Path,
    current: &Book,
    source: &Path,
    folder_mode: bool,
) -> Result<(Manifest, tempfile::TempDir)> {
    let mut archive = if folder_mode {
        None
    } else {
        Some(ZipArchive::new(regular(source)?).context("Invalid backup archive.")?)
    };
    let mut manifest = if let Some(zip) = &mut archive {
        let data = limited(zip.by_name("manifest.json")?)?;
        let mut m: Manifest = serde_json::from_slice(&data).context("Invalid backup manifest.")?;
        m.check()?;
        ensure!(
            zip.len() == 1 + files(&m.book).len(),
            "Unexpected files in backup."
        );
        m
    } else {
        folder(source)?
    };
    // Generate every destination name locally. Never extract paths supplied by an archive.
    let stage = tempfile::tempdir_in(root)?;
    let mut known = BTreeMap::new();
    for file in files(current) {
        let path = root.join("media").join(file);
        if path.try_exists()? {
            known.insert(digest(&path)?, file.to_owned());
        }
    }
    let mut urls = BTreeMap::new();
    for file in files(&manifest.book) {
        let mut input: Box<dyn Read + '_> = if let Some(zip) = &mut archive {
            let entry = zip.by_name(&format!("media/{file}"))?;
            ensure!(
                entry.size() <= MAX_BYTES && entry.compression() == zip::CompressionMethod::Stored,
                "Unsupported media entry."
            );
            Box::new(entry)
        } else {
            Box::new(media(source, file)?)
        };
        let mut tmp = tempfile::NamedTempFile::new_in(stage.path())?;
        let bytes = std::io::copy(&mut input.by_ref().take(MAX_BYTES + 1), &mut tmp)?;
        ensure!(bytes <= MAX_BYTES, "Artwork exceeds 256 MiB.");
        tmp.flush()?;
        let (ext, _) = validate(tmp.path()).map_err(anyhow::Error::msg)?;
        ensure!(
            file.ends_with(&format!(".{ext}")),
            "Artwork type does not match filename."
        );
        let hash = digest(tmp.path())?;
        let name = if let Some(existing) = known.get(&hash) {
            existing.clone()
        } else {
            let name = format!("{}.{ext}", Uuid::new_v4());
            tmp.persist_noclobber(stage.path().join(&name))?;
            known.insert(hash, name.clone());
            name
        };
        urls.insert(format!("/media/{file}"), format!("/media/{name}"));
    }
    for p in &mut manifest.book.presets {
        for url in p.art.idle.iter_mut().chain(&mut p.art.speaking) {
            if let Some(new) = urls.get(url) {
                *url = new.clone();
            }
        }
    }
    Ok((manifest, stage))
}
