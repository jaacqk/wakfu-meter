'use strict';

// Runs winhelper.ps1, a hidden PowerShell process that tells which window is
// in front.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

// PowerShell can't read a script packed in the app's archive: it gets a copy
// in workDir.
function startHelper(workDir, { onForeground = () => {}, onExit = () => {} }) {
  const script = path.join(workDir, 'winhelper.ps1');
  fs.writeFileSync(script, fs.readFileSync(path.join(__dirname, 'winhelper.ps1')));
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script];
  const child = spawn('powershell.exe', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });

  let stopped = false;
  let rest = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    const lines = (rest + chunk).split(/\r?\n/);
    rest = lines.pop();
    for (const line of lines) {
      const [kind, pid, ...title] = line.split('\t');
      if (kind === 'fg') onForeground({ pid: Number(pid), title: title.join('\t') });
    }
  });
  const exited = () => {
    if (!stopped) onExit();
    stopped = true;
  };
  child.on('error', exited);
  child.on('exit', exited);

  return {
    stop() {
      stopped = true;
      child.kill();
    },
  };
}

module.exports = { startHelper };
