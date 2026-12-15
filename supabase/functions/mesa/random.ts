/** Unbiased integers from the browser's cryptographic random source.
 * No history, seeds controlled by the app, or probability corrections. */
export type ByteSource=()=>number;
const secureByte:ByteSource=()=>{const b=new Uint8Array(1);globalThis.crypto.getRandomValues(b);return b[0];};
export function uniformIndex(size:number,source:ByteSource=secureByte):number {
  if(!Number.isInteger(size)||size<1||size>256)throw new RangeError('Intervalo inválido');
  const limit=256-(256%size);
  for(;;){const b=source();if(!Number.isInteger(b)||b<0||b>255)throw new Error('Fonte aleatória inválida');if(b<limit)return b%size;}
}
export function flipCoin(): 'cara'|'coroa' {return uniformIndex(2)===0?'cara':'coroa';}
