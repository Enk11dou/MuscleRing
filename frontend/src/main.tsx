import {lazy,Suspense} from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App.tsx';
import './app/styles.css';

const AgentLab=lazy(()=>import('./app/AgentLab.tsx').then(m=>({default:m.AgentLab})));
const lab=new URLSearchParams(location.search).has('agent-lab');
createRoot(document.getElementById('root')!).render(lab?<Suspense fallback={<p>正在打开验证页…</p>}><AgentLab/></Suspense>:<App />);
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js').catch(() => {});
}
