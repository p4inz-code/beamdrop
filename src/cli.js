const path = require('path');
const fs = require('fs');
const os = require('os');
const QRCode = require('qrcode');
const { BeamDropServer } = require('./server');
const { getNetworkInterfaces } = require('./network');

async function main() {
  const args = process.argv.slice(2);
  const pathsToShare = [];
  for (const arg of args) {
    if (arg === 'send' || arg === '--qr') continue;
    const resolved = path.resolve(arg);
    if (fs.existsSync(resolved)) pathsToShare.push(resolved);
  }

  const saveDir = path.join(os.homedir(), 'Downloads', 'BeamDrop');
  const server = new BeamDropServer({
    port: Number(process.env.BEAMDROP_PORT || 5050),
    saveDir,
    requireApproval: false
  });

  const port = await server.start();
  if (pathsToShare.length > 0) {
    const added = await server.addSharedPaths(pathsToShare, 'pc');
    console.log(`Staged ${added.length} item(s) for sharing.`);
  }

  const { recommended } = getNetworkInterfaces();
  const baseUrl = `http://${recommended.address}:${port}`;
  const qrUrl = `${baseUrl}/?q=${server.qrSecret}`;

  console.log(`\nBeamDrop CLI running at ${baseUrl}`);
  console.log(`PIN: ${server.pin}`);
  console.log(`Save Dir: ${saveDir}\n`);
  try {
    const ascii = await QRCode.toString(qrUrl, { type: 'terminal', small: true });
    console.log(ascii);
  } catch {
    console.log(`QR URL: ${qrUrl}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
