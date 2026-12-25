use std::env;
use std::fs::{self, File};
use std::io::{BufReader, Read, Seek, SeekFrom};
use sha2::{Digest, Sha256};
use xxhash_rust::xxh64::Xxh64;

fn open_safe_path(raw: &str) -> String {
    #[cfg(target_os = "windows")]
    {
        if raw.len() >= 240 && !raw.starts_with(r"\\?\") {
            if let Some(stripped) = raw.strip_prefix(r"\\") {
                return format!(r"\\?\UNC\{}", stripped);
            }
            return format!(r"\\?\{}", raw);
        }
    }
    raw.to_string()
}

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 3 {
        eprintln!("Usage: beam-core <hash|verify-manifest|chunk-hash> <file_path> [...]");
        std::process::exit(2);
    }
    let cmd = args[1].as_str();
    let path = open_safe_path(&args[2]);
    let meta = match fs::symlink_metadata(&path) {
        Ok(m) => m,
        Err(e) => {
            eprintln!("stat error: {}", e);
            std::process::exit(1);
        }
    };
    if meta.file_type().is_symlink() || !meta.is_file() {
        eprintln!("Refusing symlink or non-file target");
        std::process::exit(3);
    }
    let mut file = match File::open(&path) {
        Ok(f) => f,
        Err(e) => {
            eprintln!("open error: {}", e);
            std::process::exit(1);
        }
    };

    if cmd == "chunk-hash" {
        let offset: u64 = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(0);
        let length: usize = args.get(4).and_then(|s| s.parse().ok()).unwrap_or(4 * 1024 * 1024);
        if let Err(e) = file.seek(SeekFrom::Start(offset)) {
            eprintln!("seek error: {}", e);
            std::process::exit(1);
        }
        let mut buf = vec![0u8; length.min(64 * 1024 * 1024)];
        let mut total = 0usize;
        let mut xxh = Xxh64::new(0);
        while total < buf.len() {
            match file.read(&mut buf[total..]) {
                Ok(0) => break,
                Ok(n) => {
                    xxh.update(&buf[total..total + n]);
                    total += n;
                }
                Err(e) => {
                    eprintln!("read error: {}", e);
                    std::process::exit(1);
                }
            }
        }
        println!("{{\"offset\":{},\"length\":{},\"xxhash64\":\"{:016x}\"}}", offset, total, xxh.digest());
        return;
    }

    if cmd == "verify-manifest" {
        let chunk_size: usize = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(4 * 1024 * 1024).max(65536);
        let mut buf = vec![0u8; chunk_size];
        let mut chunks = Vec::new();
        let mut index = 0u64;
        let mut offset = 0u64;
        loop {
            let mut filled = 0usize;
            while filled < chunk_size {
                match file.read(&mut buf[filled..]) {
                    Ok(0) => break,
                    Ok(n) => filled += n,
                    Err(e) => {
                        eprintln!("read error: {}", e);
                        std::process::exit(1);
                    }
                }
            }
            if filled == 0 { break; }
            let mut xxh = Xxh64::new(0);
            xxh.update(&buf[..filled]);
            chunks.push(format!(
                "{{\"index\":{},\"offset\":{},\"size\":{},\"xxhash64\":\"{:016x}\"}}",
                index, offset, filled, xxh.digest()
            ));
            index += 1;
            offset += filled as u64;
        }
        println!("{{\"size\":{},\"chunkSize\":{},\"chunks\":[{}]}}", meta.len(), chunk_size, chunks.join(","));
        return;
    }

    if cmd != "hash" {
        eprintln!("Unknown command: {}", cmd);
        std::process::exit(2);
    }
    let mut reader = BufReader::with_capacity(1024 * 1024, file);
    let mut sha = Sha256::new();
    let mut xxh = Xxh64::new(0);
    let mut buf = vec![0u8; 1024 * 1024];
    loop {
        match reader.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                sha.update(&buf[..n]);
                xxh.update(&buf[..n]);
            }
            Err(e) => {
                eprintln!("read error: {}", e);
                std::process::exit(1);
            }
        }
    }
    let sha_hex: String = sha.finalize().iter().map(|b| format!("{:02x}", b)).collect();
    let xxh_hex = format!("{:016x}", xxh.digest());
    println!("{{\"sha256\":\"{}\",\"xxhash64\":\"{}\",\"size\":{}}}", sha_hex, xxh_hex, meta.len());
}
