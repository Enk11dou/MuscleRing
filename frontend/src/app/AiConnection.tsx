import { useEffect, useRef, useState } from 'react';

export function AiConnection({ configured, onConnected }: { configured: boolean; onConnected: () => void }) {
  const localHost=['localhost','127.0.0.1','[::1]'].includes(window.location.hostname);
  const [setupAllowed,setSetupAllowed]=useState(true);
  const localSetup=localHost&&setupAllowed;
  const [model, setModel] = useState('deepseek-flash');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [verified, setVerified] = useState(false);
  const touched = useRef(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    let active = true;
    void fetch('/api/v1/health').then(r => r.json()).then((data: { model?: string; aiVerified?: boolean; setupAllowed?: boolean }) => {
      if (active) { setSetupAllowed(data.setupAllowed!==false); if (data.model && !touched.current) setModel(data.model); setVerified(data.aiVerified === true); }
    }).catch(() => {});
    return () => { active = false; controller.current?.abort(); };
  }, []);
  async function connect() {
    setBusy(true); setError(''); setMessage('');
    const abort = new AbortController(); controller.current = abort;
    const timer = setTimeout(() => abort.abort(), 35_000);
    try {
      const response = await fetch('/api/v1/ai/connect', { method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-MuscleRing-Setup': '1' },
        body: JSON.stringify({ apiKey: key, model: model.trim() }), signal: abort.signal });
      const data = await response.json() as { detail?: string; aiVerified?: boolean; sampleSetCount?: number };
      if (!response.ok) throw new Error(data.detail ?? '连接未成功');
      if (data.aiVerified !== true || data.sampleSetCount !== 4) throw new Error('连接结果未通过校验');
      setKey(''); setVerified(true); setMessage('已连接 DeepSeek，四组示例解析通过。'); onConnected();
    } catch (e) { if (!abort.signal.aborted) setError(e instanceof Error ? e.message : '连接未成功');
      else setError('连接已取消或超时，可重试'); }
    finally { clearTimeout(timer); setBusy(false); }
  }
  return <section className="ai-connection">
    <p>{!setupAllowed ? (configured?'AI由试用版服务端提供。':'试用版AI尚未由管理员配置，手工记录仍可使用。') : verified ? '本次运行已验证连接' : configured ? '已有服务端配置，可验证或更新' : '填写你的 DeepSeek 配置即可开始文字识别。'}</p>
    {!localSetup ? <p className="muted">{setupAllowed?'AI由电脑提供，修改连接请在电脑本机设置中操作。':'AI由试用版服务端提供，连接配置由管理员维护。'}</p> : <form onSubmit={event => { event.preventDefault(); void connect(); }}>
      <fieldset disabled={busy}>
        <label className="field">DeepSeek API 密钥<input type="password" autoComplete="off" spellCheck={false} value={key} maxLength={512}
          placeholder={configured ? '留空使用当前密钥' : 'sk-…'} onChange={e => setKey(e.target.value)}/></label>
        <label className="field">模型名称<input value={model} autoComplete="off" spellCheck={false} maxLength={100} required onChange={e => { touched.current = true; setModel(e.target.value); }}/></label>
      </fieldset>
      <small>密钥仅保存在本机服务端，不进入训练备份。验证会向 DeepSeek 发送固定四组示例，产生正常 API 调用费用；不会发送你的历史记录。</small>
      {error && <p role="alert" className="warning-text">{error}</p>}{message && <p role="status" className="connection-success">{message}</p>}
      <button className="primary wide" type="submit" disabled={busy || !model.trim() || !configured && !key.trim()}>{busy ? '正在连接并验证…' : '连接并验证'}</button>
    </form>}
  </section>;
}
