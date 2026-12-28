import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {loadEnvFile} from 'node:process';
if(existsSync('.env'))loadEnvFile('.env');
const python=process.platform==='win32'?'.venv/Scripts/python.exe':'.venv/bin/python';
const child=spawn(python,['scripts/evaluate_parse_types.py',...process.argv.slice(2)],{stdio:'inherit',env:process.env});
child.on('exit',code=>process.exit(code??1));
child.on('error',()=>{console.error('无法启动本地分类评测');process.exit(1);});
