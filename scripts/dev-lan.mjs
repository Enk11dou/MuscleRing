import {networkInterfaces} from 'node:os';
import {spawn} from 'node:child_process';
const entries=Object.entries(networkInterfaces());
const addresses=[...entries.filter(([name])=>name==='en0'),...entries.filter(([name])=>name!=='en0')].flatMap(([,rows])=>rows??[]);
const host=addresses.find(a=>a.family==='IPv4'&&!a.internal&&(/^(192\.168\.|10\.)/.test(a.address)||/^172\.(1[6-9]|2\d|3[01])\./.test(a.address)))?.address;
if(!host){console.error('没有找到局域网地址，请连接Wi-Fi后重试。');process.exit(1);}
let backend=null;
try{const response=await fetch('http://127.0.0.1:8000/api/v1/health',{signal:AbortSignal.timeout(1500)});const result=await response.json();if(!response.ok||result.provider!=='DeepSeek')throw new Error('port occupied');}
catch(error){if(error.message==='port occupied'){console.error('8000端口被其他服务占用，未启动。');process.exit(1);}backend=spawn(process.execPath,['scripts/run-backend.mjs','dev'],{stdio:'inherit'});}
const vite=spawn(process.execPath,['node_modules/vite/bin/vite.js','--configLoader','native','--host',host,'--port','5173','--strictPort'],{stdio:'inherit',env:{...process.env,MUSCLERING_LAN_HOST:host}});
console.log(`手机访问：http://${host}:5173 （同一Wi-Fi；保存前端修改后自动更新）`);
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{vite.kill(signal);backend?.kill(signal);});
vite.on('exit',code=>{backend?.kill('SIGTERM');process.exit(code??1);});
vite.on('error',()=>{backend?.kill('SIGTERM');process.exit(1);});
