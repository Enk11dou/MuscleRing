type RandomSource=Pick<Crypto,'getRandomValues'>&{randomUUID?:()=>string};
/** LAN HTTP lacks randomUUID; getRandomValues remains available. No Math.random IDs. */
export function createId(source:RandomSource=globalThis.crypto):string {
 if(typeof source?.randomUUID==='function')return source.randomUUID();
 if(typeof source?.getRandomValues!=='function')throw new Error('浏览器缺少随机数支持，请更换或更新浏览器；已有记录仍保留。');
 const bytes=source.getRandomValues(new Uint8Array(16));
 bytes[6]=(bytes[6]!&0x0f)|0x40;bytes[8]=(bytes[8]!&0x3f)|0x80;
 const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
