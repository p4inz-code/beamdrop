// BeamDrop 4 MB Block-Level Delta Sync Engine (v5.3.0)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_BLOCK_SIZE = 4 * 1024 * 1024; // 4 MB

function computeBlockHashes(filePath, blockSize = DEFAULT_BLOCK_SIZE) {
  const resolved = path.resolve(filePath);
  const st = fs.lstatSync(resolved);
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new Error('Delta sync refuses symlinks or non-regular files');
  }
  const bSize = Math.max(4096, Number(blockSize) || DEFAULT_BLOCK_SIZE);
  const fd = fs.openSync(resolved, 'r');
  const blocks = [];
  const buf = Buffer.allocUnsafe(Math.min(bSize, Math.max(4096, st.size)));
  let offset = 0;
  let index = 0;
  try {
    while (offset < st.size) {
      const toRead = Math.min(bSize, st.size - offset);
      const bytesRead = fs.readSync(fd, buf, 0, toRead, offset);
      if (bytesRead <= 0) break;
      const hash = crypto.createHash('sha256').update(buf.subarray(0, bytesRead)).digest('hex');
      blocks.push({ index, offset, length: bytesRead, sha256: hash });
      offset += bytesRead;
      index++;
    }
  } finally {
    fs.closeSync(fd);
  }
  return { fileSize: st.size, blockSize: bSize, blocks };
}

function diffBlocks(sourceBlocks = [], targetBlocks = []) {
  const targetMap = new Map(targetBlocks.map((b) => [b.index, b.sha256]));
  const changed = [];
  let transferBytes = 0;
  let totalBytes = 0;
  for (const src of sourceBlocks) {
    totalBytes += src.length;
    if (targetMap.get(src.index) !== src.sha256) {
      changed.push(src);
      transferBytes += src.length;
    }
  }
  return {
    totalBlocks: sourceBlocks.length,
    changedBlocks: changed,
    unchangedCount: sourceBlocks.length - changed.length,
    transferBytes,
    savedBytes: totalBytes - transferBytes
  };
}

module.exports = { DEFAULT_BLOCK_SIZE, computeBlockHashes, diffBlocks };
