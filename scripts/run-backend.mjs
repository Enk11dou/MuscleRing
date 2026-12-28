import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
if (process.argv[2] !== 'test' && process.env.MUSCLERING_TEST !== '1' && existsSync('.env')) loadEnvFile('.env');
const python = process.env.PYTHON_BIN || (process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python');
if (!existsSync(python)) {
  console.error('请先创建 .venv 并安装 backend/requirements-dev.txt；参见 README。');
  process.exit(1);
}
const args = process.argv.slice(2);
if(args[0]!=='test'&&process.env.MUSCLERING_TEST!=='1')process.env.MUSCLERING_WORKOUT_AGENT='1';
if(args[0]==='agent-lab')process.env.MUSCLERING_AGENT_LAB='1';
const child = spawn(python, args[0] === 'test' ? ['-m', 'pytest', 'backend/tests', '-q'] :
  ['-m', 'uvicorn', 'backend.app:app', '--host', '127.0.0.1', '--port', '8000', '--no-access-log', ...(args[0] === 'dev' ? ['--reload', '--reload-dir', 'backend'] : [])], { stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', code => process.exit(code ?? 1));
child.on('error', error => { console.error(error.message); process.exit(1); });
