import {useState} from 'react';

const KEY='musclering-rest-alerts-v1';
interface Alerts {sound:boolean;vibration:boolean}
let memory:Alerts={sound:false,vibration:false};
export function readRestAlerts():Alerts {
  try{const value:unknown=JSON.parse(localStorage.getItem(KEY)??'null');
    if(value&&typeof value==='object'&&'sound' in value&&'vibration' in value&&typeof value.sound==='boolean'&&typeof value.vibration==='boolean')memory={sound:value.sound,vibration:value.vibration};
  }catch{/* Keep this page's preference if storage is unavailable. */}
  return memory;
}
let audio:AudioContext|null=null;
export async function unlockRestAudio():Promise<boolean> {
  try{
    audio??=new AudioContext();
    if(audio.state==='suspended')await audio.resume();
    return audio.state==='running';
  }catch{return false;}
}
function beep():boolean {
  if(!audio||audio.state!=='running')return false;
  try{
    for(const offset of [0,0.25]){
      const oscillator=audio.createOscillator(),gain=audio.createGain(),start=audio.currentTime+offset;
      oscillator.frequency.value=880;
      gain.gain.setValueAtTime(0,start);gain.gain.linearRampToValueAtTime(0.12,start+0.015);gain.gain.exponentialRampToValueAtTime(0.001,start+0.15);
      oscillator.connect(gain);gain.connect(audio.destination);oscillator.start(start);oscillator.stop(start+0.17);
      oscillator.onended=()=>{oscillator.disconnect();gain.disconnect();};
    }
    return true;
  }catch{return false;}
}
export function alertRestFinished():boolean {
  const prefs=readRestAlerts();let delivered=false;
  if(prefs.sound)delivered=beep();
  if(prefs.vibration&&typeof navigator.vibrate==='function')try{delivered=navigator.vibrate([150,100,150])||delivered;}catch{/* Visual reminder remains available. */}
  return delivered;
}
export function RestAlertSettings() {
  const [prefs,setPrefs]=useState(readRestAlerts);
  const [message,setMessage]=useState('');
  const vibrationSupported=typeof navigator.vibrate==='function';
  function change(next:Alerts){
    memory=next;setPrefs(next);
    try{localStorage.setItem(KEY,JSON.stringify(next));setMessage('已保存');}catch{setMessage('仅本页生效，浏览器无法保存提醒设置');}
    if(next.sound)void unlockRestAudio();
  }
  async function preview(){
    if(prefs.sound)await unlockRestAudio();
    const delivered=alertRestFinished();
    setMessage(delivered?'已尝试提醒，请确认设备是否实际响铃或振动':'未能发出提醒，请检查开关及浏览器支持');
  }
  return <section className="card rest-alert-settings"><h2>休息提醒</h2>
    <label><span>到时提示音</span><input type="checkbox" checked={prefs.sound} onChange={event=>change({...prefs,sound:event.target.checked})}/></label>
    <label><span>到时振动</span><input type="checkbox" disabled={!vibrationSupported} checked={prefs.vibration&&vibrationSupported} onChange={event=>change({...prefs,vibration:event.target.checked})}/></label>
    {!vibrationSupported&&<p className="muted">当前浏览器不支持网页振动，可使用提示音。</p>}
    <p className="muted">提醒开关自动保存。请保持训练页打开；锁屏或切到后台可能无法准时提醒。</p>
    <button type="button" className="secondary" disabled={!prefs.sound&&!(prefs.vibration&&vibrationSupported)} onClick={()=>void preview()}>试一下提醒</button>
    <p role="status" className="muted">{message}</p>
  </section>;
}
