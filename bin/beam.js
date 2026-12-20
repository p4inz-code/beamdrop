#!/usr/bin/env node
// Unified Beam Suite CLI (`beam drop`, `beam stream`, `beam launcher`, `beam doctor`, `beam mesh`, `beam mcp`)
const path = require('path');
const { spawn } = require('child_process');
const { runDoctor } = require('../src/shared/doctor');
const { getNetworkInterfaces } = require('../src/network');
const { BeamMcpServer } = require('../src/mcp/server');

const args = process.argv.slice(2);
const cmd = (args[0] || 'help').toLowerCase();

async function main() {
  if (cmd === 'doctor') {
    const report = await runDoctor();
    if (args.includes('--json')) {
      process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    } else {
      console.log(`Beam Doctor (${report.platform}/${report.arch}) — ${report.healthyCount}/${report.totalCount} healthy`);
      for (const c of report.checks) {
        console.log(` [${c.status.toUpperCase()}] ${c.title}: ${c.detail}`);
      }
    }
    return;
  }

  if (cmd === 'mesh') {
    const netInfo = getNetworkInterfaces();
    const ifaces = Array.isArray(netInfo) ? netInfo : (netInfo?.interfaces || []);
    if (args.includes('--json')) {
      process.stdout.write(JSON.stringify({ interfaces: ifaces }, null, 2) + '\n');
    } else {
      console.log('Beam Shared Network Interfaces:');
      for (const i of ifaces) {
        console.log(` - ${i.name} (${i.address}) [USB=${Boolean(i.isUsb)}, VPN=${Boolean(i.isVpn)}]`);
      }
    }
    return;
  }

  if (cmd === 'mcp') {
    const pkg = require('../package.json');
    const mcp = new BeamMcpServer({ version: pkg.version });
    mcp.startStdio();
    return;
  }

  if (cmd === 'drop') {
    const rest = args.slice(1);
    if (rest.length > 0 && !rest[0].startsWith('-')) {
      process.argv = [process.argv[0], path.join(__dirname, '..', 'src', 'cli.js'), 'send', ...rest];
      require('../src/cli.js');
      return;
    }
    spawn(require('electron'), [path.join(__dirname, '..', 'src', 'main.js'), '--beamdrop'], { detached: true, stdio: 'ignore' }).unref();
    return;
  }

  if (cmd === 'stream') {
    spawn(require('electron'), [path.join(__dirname, '..', 'apps', 'beamstream', 'main.js')], { detached: true, stdio: 'ignore' }).unref();
    return;
  }

  if (cmd === 'lock' || cmd === 'dailies' || cmd === 'kvm' || cmd === 'gate') {
    const dir = cmd === 'lock' ? 'beamlock' : cmd === 'dailies' ? 'beamdailies' : cmd === 'kvm' ? 'beamkvm' : 'beamgate';
    spawn(require('electron'), [path.join(__dirname, '..', 'apps', dir, 'main.js')], { detached: true, stdio: 'ignore' }).unref();
    return;
  }

  if (cmd === 'launcher') {
    spawn(require('electron'), [path.join(__dirname, '..', 'apps', 'launcher', 'main.js')], { detached: true, stdio: 'ignore' }).unref();
    return;
  }

  console.log([
    'Beam Suite CLI',
    '  beam launcher       Open Beam Launcher hub',
    '  beam drop [path]    Launch BeamDrop or beam file/folder via terminal QR',
    '  beam stream         Launch BeamStream host',
    '  beam lock           Launch BeamLock asset vault',
    '  beam dailies        Launch BeamDailies proxy & review',
    '  beam kvm            Launch BeamKVM peer hub',
    '  beam gate           Launch BeamGate network control plane',
    '  beam doctor [--json] Run pre-flight diagnostics',
    '  beam mesh [--json]  List LAN, USB & VPN/Tailscale interfaces',
    '  beam mcp            Start stdio MCP server (Airgap-safe)'
  ].join('\n'));
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err?.message || err);
    process.exit(1);
  });
}

module.exports = { main };
