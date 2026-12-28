import {copyFileSync,existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const work=resolve(root,'../../work');mkdirSync(work,{recursive:true});
if(!existsSync(join(root,'dist/index.html')))throw new Error('请先运行 npm run build');
const stage=mkdtempSync(join(work,'musclering-cloudbase-'));
const files=[];
function copy(source,target){if(lstatSync(source).isSymbolicLink())throw new Error('不打包符号链接');mkdirSync(dirname(join(stage,target)),{recursive:true});copyFileSync(source,join(stage,target));files.push(target);}
function tree(source,target){for(const entry of readdirSync(source,{withFileTypes:true})){const src=join(source,entry.name),dst=join(target,entry.name);if(entry.isDirectory())tree(src,dst);else copy(src,dst);}}
// Explicit allowlist: no .env, developer credentials, DB exports, local drafts, or tests.
for(const name of ['agent_lab.py','sheet.py','workout_candidates.py','exercise_names.json','ai_debug.py','app.py','cloud_entry.py','configuration.py'])copy(join(root,'backend',name),'backend/'+name);
tree(join(root,'dist'),'dist');
for(const name of ['Dockerfile','.dockerignore','requirements-cloud.txt','runtime.env.example','README.md'])copy(join(root,'deploy/cloudbase',name),name);
const manifest=files.sort().map(path=>({path,bytes:lstatSync(join(stage,path)).size,sha256:createHash('sha256').update(readFileSync(join(stage,path))).digest('hex')}));
writeFileSync(join(stage,'MANIFEST.json'),JSON.stringify({format:'musclering-cloudbase-container-v1',files:manifest},null,2)+'\n');
const out=resolve(root,'../MuscleRing-CloudBase-trial.zip');
// zip -FS removes stale entries if a previous package exists.
execFileSync('zip',['-q','-r','-FS',out,'.'],{cwd:stage});execFileSync('unzip',['-tq',out],{stdio:'pipe'});
const listed=execFileSync('unzip',['-Z1',out],{encoding:'utf8'}).trim().split('\n').filter(p=>!p.endsWith('/'));
const expected=[...files,'MANIFEST.json'].sort();
if(JSON.stringify(listed.sort())!==JSON.stringify(expected))throw new Error('ZIP清单不匹配');
console.log(JSON.stringify({zip:out,files:listed.length,bytes:lstatSync(out).size,staging:stage,integrity:'passed'},null,2));
