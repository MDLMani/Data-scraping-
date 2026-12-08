import { spawn } from 'node:child_process';

const api = spawn('node', ['server/index.js'], {
  stdio: 'inherit',
  env: { ...process.env, PORT: process.env.PORT || '3001' },
});

const ui = spawn('npx', ['vite', '--host', '127.0.0.1'], {
  stdio: 'inherit',
});

function shutdown() {
  api.kill('SIGTERM');
  ui.kill('SIGTERM');
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

api.on('exit', (code) => {
  if (code !== null && code !== 0) {
    ui.kill('SIGTERM');
    process.exit(code);
  }
});

ui.on('exit', (code) => {
  if (code !== null && code !== 0) {
    api.kill('SIGTERM');
    process.exit(code);
  }
});
