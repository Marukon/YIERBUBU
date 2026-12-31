use std::{
    fs,
    io::{self, Write},
    path::Path,
    sync::atomic::{AtomicU64, Ordering},
};

static SEQUENCE: AtomicU64 = AtomicU64::new(1);

// Never unlink the previous file before the replacement succeeds.
pub(crate) fn rename_atomic_with_retry(temp: &Path, target: &Path) -> io::Result<()> {
    // A failed replace must leave the previous settings intact. Windows
    // scanners can hold a transient lock even when the directory is writable.
    #[cfg(windows)]
    for _ in 0..2 {
        match fs::rename(temp, target) {
            Err(err) if matches!(err.raw_os_error(), Some(5 | 32 | 33)) => {
                std::thread::sleep(std::time::Duration::from_millis(15));
            }
            result => return result,
        }
    }
    fs::rename(temp, target)
}

pub(crate) fn write(target: &Path, bytes: &[u8]) -> io::Result<()> {
    let parent = target.parent().ok_or(io::ErrorKind::InvalidInput)?;
    fs::create_dir_all(parent)?;
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    for _ in 0..64 {
        let seq = SEQUENCE.fetch_add(1, Ordering::Relaxed);
        let temp = parent.join(format!(".tmp-{}-{seq}", std::process::id()));
        let mut file = match options.open(&temp) {
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            other => other?,
        };
        let result = file.write_all(bytes);
        drop(file);
        let result = result.and_then(|_| rename_atomic_with_retry(&temp, target));
        if result.is_err() {
            let _ = fs::remove_file(temp);
        }
        return result;
    }
    Err(io::ErrorKind::AlreadyExists.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn concurrent_saves_leave_one_complete_copy_and_no_temporary_files() {
        let dir = std::env::temp_dir().join(format!("yb-atomic-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("settings.json");
        std::thread::scope(|scope| {
            for i in 0u8..8 {
                let path = &path;
                scope.spawn(move || write(path, &[i; 4096]).unwrap());
            }
        });
        let result = fs::read(&path).unwrap();
        assert_eq!(result, vec![result[0]; 4096]);
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        fs::remove_file(&path).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
