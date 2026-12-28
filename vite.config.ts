import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';

const lanHost=process.env.MUSCLERING_LAN_HOST;
const lanOrigin=lanHost?`http://${lanHost}:5173`:null;

export default defineConfig({
  appType: 'mpa',
  optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'js-rich-body-highlighter/react'] },
  server: {
    fs:{deny:['.env','.env.*','*.{crt,pem}','**/.git/**','**/.venv/**','**/backend/**']},
    proxy:{'/api':{target:'http://127.0.0.1:8000',changeOrigin:true,configure(proxy){
      proxy.on('proxyReq',(upstream,request)=>{
        // A single explicit LAN origin is translated for the loopback companion.
        if(lanOrigin&&request.headers.origin===lanOrigin)upstream.setHeader('origin','http://127.0.0.1:5173');
      });
    }}},
  },
  plugins: [{
    name:'lan-setup-boundary',
    configureServer(server){if(!lanHost)return;server.middlewares.use((req,res,next)=>{
      const path=(req.url??'').split('?')[0];
      if(path==='/api/v1/ai/connect'||path?.startsWith('/api/v1/ai/connect/')){
        res.statusCode=403;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({detail:'AI已由电脑提供，请在电脑本机设置中修改连接。'}));return;
      }
      next();
    });},
  },{
    name: 'local-offline-shell',
    generateBundle(_options, bundle) {
      const files = ['/', ...Object.keys(bundle).map(name => '/' + name)];
      const key = 'musclering-' + createHash('sha256').update(files.join('|')).digest('hex').slice(0, 12);
      const code = 'const CACHE=' + JSON.stringify(key) + ';const FILES=' + JSON.stringify(files) + ';' +
        "self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)));});" +
        "self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('musclering-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});" +
        "self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin||u.pathname.startsWith('/api/'))return;" +
        "if(e.request.mode==='navigate'){e.respondWith(fetch(e.request).catch(()=>caches.match('/').then(r=>r||Response.error())));}" +
        "else if(u.pathname.startsWith('/assets/')){e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request)));}});";
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: code });
    },
  }],
});
