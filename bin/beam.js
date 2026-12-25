#!/usr/bin/env node
// Unified Beam Suite CLI (`beam drop`, `beam stream`, `beam launcher`, `beam doctor`, `beam mesh`, `beam mcp`)
const path = require('path');
const { spawn } = require('child_process');
const fs = require('fs');
const { runDoctor } = require('../src/shared/doctor');
const { getNetworkInterfaces } = require('../src/network');
const { BeamMcpServer } = require('../src/mcp/server');
const { StudioAuditLog } = require('../src/shared/audit-log');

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

  if (cmd === 'audit') {
    const sub = (args[1] || 'verify').toLowerCase();
    const logIdx = args.indexOf('--log');
    const logPath = logIdx >= 0 && args[logIdx + 1] ? args[logIdx + 1] : undefined;
    const audit = new StudioAuditLog(logPath ? { logPath } : {});
    if (sub === 'verify') {
      const result = audit.verifyChain();
      if (args.includes('--json')) {
        process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      } else {
        console.log(result.valid
          ? `Audit chain OK (${result.count} entries, head ${result.headHash})`
          : `Audit chain TAMPERED at #${result.brokenAt}: ${result.reason}`);
      }
      if (!result.valid) process.exit(1);
      return;
    }
  }

  if (cmd === 'serve' && args.includes('--headless')) {
    const modArg = args.find((a) => a.startsWith('--modules=')) || '--modules=lock,dailies';
    const modules = new Set(modArg.replace('--modules=', '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
    const wsIdx = args.indexOf('--workspace');
    const workspace = wsIdx >= 0 && args[wsIdx + 1] ? path.resolve(args[wsIdx + 1]) : null;
    const isDryRun = args.includes('--dry-run');
    const started = [];
    if (modules.has('lock')) {
      const { BeamLockEngine } = require('../apps/beamlock/engine');
      const { BeamLockServer } = require('../apps/beamlock/server');
      const engine = new BeamLockEngine({ workspaceDir: workspace });
      const srv = new BeamLockServer({ engine, port: isDryRun ? 0 : 5090 });
      const info = isDryRun ? { port: 5090 } : await srv.start();
      started.push({ module: 'beamlock', port: info.port });
    }
    if (modules.has('dailies')) {
      const { BeamDailiesEngine } = require('../apps/beamdailies/engine');
      const { BeamDailiesServer } = require('../apps/beamdailies/server');
      const engine = new BeamDailiesEngine({});
      const srv = new BeamDailiesServer({ engine, port: isDryRun ? 0 : 5065 });
      const info = isDryRun ? { port: 5065 } : await srv.start();
      started.push({ module: 'beamdailies', port: info.port });
    }
    if (modules.has('kvm')) {
      const { BeamKvmEngine } = require('../apps/beamkvm/engine');
      const { BeamKvmServer } = require('../apps/beamkvm/server');
      const engine = new BeamKvmEngine({});
      const srv = new BeamKvmServer({ engine, port: isDryRun ? 0 : 5075 });
      const info = isDryRun ? { port: 5075 } : await srv.start();
      started.push({ module: 'beamkvm', port: info.port });
    }
    if (isDryRun) {
      process.stdout.write(JSON.stringify({ ok: true, headless: true, dryRun: true, started }, null, 2) + '\n');
      process.exit(0);
    }
    console.log('Beam Studio Headless Daemon active:', JSON.stringify(started));
    return;
  }

  if (cmd === 'lock' && (args[1] === 'acquire' || args[1] === 'release')) {
    const action = args[1];
    const wsDir = path.resolve(args[2] || '.');
    const relPath = args[3];
    if (!relPath) throw new Error(`Usage: beam lock ${action} <workspace> <relativePath>`);
    const st = fs.lstatSync(wsDir);
    if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('Workspace must be a real directory');
    const { BeamLockEngine } = require('../apps/beamlock/engine');
    const engine = new BeamLockEngine({ workspaceDir: wsDir });
    if (action === 'acquire') {
      const lock = await engine.acquireLock({ relativePath: relPath });
      process.stdout.write(JSON.stringify({ ok: true, lock }, null, 2) + '\n');
    } else {
      const res = await engine.releaseLock({ relativePath: relPath });
      process.stdout.write(JSON.stringify({ ok: true, ...res }, null, 2) + '\n');
    }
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
    '  beam mcp            Start stdio MCP server (Airgap-safe)',
    '  beam serve --headless --modules=lock,dailies  Start headless NAS daemon',
    '  beam audit verify   Verify hash-chained studio audit log'
  ].join('\n'));
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err?.message || err);
    process.exit(1);
  });
}

module.exports = { main };
