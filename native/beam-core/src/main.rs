use std::env;
use std::fs::{self, File};
use std::io::{BufReader, Read};
use sha2::{Digest, Sha256};
use xxhash_rust::xxh64::Xxh64;

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 3 || args[1] != "hash" {
        eprintln!("Usage: beam-core hash <file_path>");
        std::process::exit(2);
    }
    let path = &args[2];
    let meta = match fs::symlink_metadata(path) {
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
    let file = match File::open(path) {
        Ok(f) => f,
        Err(e) => {
            eprintln!("open error: {}", e);
            std::process::exit(1);
        }
    };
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
