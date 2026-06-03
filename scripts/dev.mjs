import { spawn } from 'node:child_process';

const processes = [];

function run(command, args, name) {
  const child = spawn(command, args, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: name === 'local data server' ? { ...process.env, WORK_PLANNER_PORT: '8787' } : process.env,
  });
  processes.push(child);
  child.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`${name} exited with code ${code}`);
      stopAll();
      process.exit(code);
    }
  });
  return child;
}

function stopAll() {
  for (const child of processes) {
    if (!child.killed) {
      child.kill();
    }
  }
}

process.on('SIGINT', () => {
  stopAll();
  process.exit(0);
});

process.on('SIGTERM', () => {
  stopAll();
  process.exit(0);
});

run('node', ['scripts/server.mjs'], 'local data server');
run('npx', ['vite', '--host', '0.0.0.0', '--port', '5173'], 'vite');
