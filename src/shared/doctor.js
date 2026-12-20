// Beam Doctor — Cross-Platform Pre-Flight Diagnostics (v4.3.0+)
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { execFile } = require('child_process');
const { getNetworkInterfaces } = require('../network');

function execCheck(cmd, args, timeoutMs = 2500) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout: timeoutMs }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function checkPortFree(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, host);
  });
}

async function runDoctor({ saveDir } = {}) {
  const checks = [];
  const targetDir = saveDir || path.join(os.homedir(), 'Downloads', 'BeamDrop');

  // 1. Loopback & Core Ports
  const p5050 = await checkPortFree(5050);
  const p5070 = await checkPortFree(5070);
  const p5080 = await checkPortFree(5080);
  checks.push({
    id: 'ports',
    title: 'Loopback & Core Ports (5050 / 5070 / 5080)',
    status: (p5050 || p5070 || p5080) ? 'pass' : 'warn',
    detail: `5050(Drop): ${p5050 ? 'free' : 'in-use'}, 5070(Stream): ${p5070 ? 'free' : 'in-use'}, 5080(MCP): ${p5080 ? 'free' : 'in-use'}`
  });

  // 2. Network / VPN / USB Interfaces
  const netInfo = getNetworkInterfaces();
  const ifaces = Array.isArray(netInfo) ? netInfo : (netInfo?.interfaces || []);
  const vpnCount = ifaces.filter((i) => i.isVpn).length;
  const usbCount = ifaces.filter((i) => i.isUsb).length;
  checks.push({
    id: 'network',
    title: 'Network, USB Tethering & VPN Mesh',
    status: ifaces.length > 0 ? 'pass' : 'warn',
    detail: ifaces.length > 0
      ? `${ifaces.length} active interface(s) (${usbCount} USB, ${vpnCount} VPN/Tailscale)`
      : 'No active LAN/Wi-Fi/USB adapters detected'
  });

  // 3. FFmpeg & Hardware Encoders
  const ff = await execCheck('ffmpeg', ['-version']);
  let hwHint = 'Not installed (optional for MKV/1080p live transcode)';
  if (ff.ok) {
    const enc = await execCheck('ffmpeg', ['-hide_banner', '-encoders']);
    const hw = [];
    if (/h264_nvenc/.test(enc.stdout)) hw.push('NVENC');
    if (/h264_qsv/.test(enc.stdout)) hw.push('QuickSync');
    if (/h264_amf/.test(enc.stdout)) hw.push('AMF');
    if (/h264_videotoolbox/.test(enc.stdout)) hw.push('VideoToolbox');
    if (/h264_vaapi/.test(enc.stdout)) hw.push('VAAPI');
    hwHint = hw.length ? `Available (${hw.join(', ')})` : 'Available (software x264)';
  }
  checks.push({
    id: 'ffmpeg',
    title: 'FFmpeg & Hardware Transcode',
    status: ff.ok ? 'pass' : 'info',
    detail: hwHint
  });

  // 4. Windows MAX_PATH / LongPathsEnabled (crucial for ARRI/RED/Sony DIT ingest)
  if (process.platform === 'win32') {
    const reg = await execCheck('reg.exe', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\FileSystem', '/v', 'LongPathsEnabled']);
    const enabled = /0x1\b/.test(reg.stdout);
    checks.push({
      id: 'longpath',
      title: 'Windows LongPathsEnabled (MAX_PATH)',
      status: enabled ? 'pass' : 'info',
      detail: enabled ? 'Enabled globally; BeamLock also enforces \\\\?\\ extended paths' : 'Registry flag off (BeamLock still uses \\\\?\\ extended-length paths safely)'
    });
  } else {
    checks.push({
      id: 'longpath',
      title: 'Filesystem Path Length',
      status: 'pass',
      detail: `${process.platform} supports extended paths natively`
    });
  }

  // 5. Save Folder Writability & Free Space
  let diskStatus = 'pass';
  let diskDetail = `${targetDir} ready`;
  try {
    fs.mkdirSync(targetDir, { recursive: true });
    if (typeof fs.statfsSync === 'function') {
      const st = fs.statfsSync(targetDir);
      const freeGb = ((st.bavail * st.bsize) / (1024 ** 3)).toFixed(1);
      diskDetail = `${freeGb} GB free in ${targetDir}`;
      if (Number(freeGb) < 2) diskStatus = 'warn';
    }
  } catch (err) {
    diskStatus = 'warn';
    diskDetail = `Cannot write to ${targetDir}: ${err?.message || 'error'}`;
  }
  checks.push({
    id: 'storage',
    title: 'Save Folder & Disk Headroom',
    status: diskStatus,
    detail: diskDetail
  });

  const healthyCount = checks.filter((c) => c.status === 'pass' || c.status === 'info').length;
  return {
    ok: checks.every((c) => c.status !== 'fail'),
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.version,
    healthyCount,
    totalCount: checks.length,
    checks
  };
}

module.exports = { runDoctor, checkPortFree };
