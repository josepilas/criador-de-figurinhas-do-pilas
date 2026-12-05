// SPDX-License-Identifier: MPL-2.0 AND MIT
// Adaptação do envelope e streamingSidecar de src/sound-sticker.ts, preservando seus créditos.
import { getMediaKeys } from '@oxidezap/baileyrs/host';
import { encodeProto, type UploadMediaResult } from '@oxidezap/whatsapp-rust-bridge/host';
const concat=(...parts:Uint8Array[])=>{const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let at=0;for(const p of parts){out.set(p,at);at+=p.length;}return out;};
const bytes=(value:Uint8Array)=>Uint8Array.from(value).buffer;
const varint=(n:number)=>{const out=[];do{let b=n%128;n=Math.floor(n/128);if(n)b|=128;out.push(b);}while(n);return new Uint8Array(out);};
const field=(n:number,payload:Uint8Array)=>concat(varint(n*8+2),varint(payload.length),payload);
export async function sidecar(audio:Uint8Array,upload:UploadMediaResult):Promise<Uint8Array>{
  const {iv,cipherKey,macKey}=await getMediaKeys(upload.mediaKey,'audio');
  if(!macKey)throw new Error('Derivação de chaves de áudio incompleta.');
  const aes=await crypto.subtle.importKey('raw',bytes(cipherKey),'AES-CBC',false,['encrypt']);
  const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-CBC',iv:bytes(iv)},aes,bytes(audio)));
  const hmacKey=await crypto.subtle.importKey('raw',bytes(macKey),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const hmac=async(value:Uint8Array)=>new Uint8Array(await crypto.subtle.sign('HMAC',hmacKey,bytes(value))).slice(0,10);
  const mac=await hmac(concat(iv,encrypted));
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes(concat(encrypted,mac))));
  if(digest.length!==upload.fileEncSha256.length||digest.some((b,i)=>b!==upload.fileEncSha256[i]))throw new Error('O áudio cifrado não corresponde ao upload.');
  const chunks=[];for(let at=0;at<encrypted.length;at+=65536)chunks.push(await hmac(concat(at===0?iv:encrypted.slice(at-16,at),encrypted.slice(at,at+65536))));
  return concat(...chunks);
}
export function soundEnvelope(sticker:UploadMediaResult,audio:UploadMediaResult,streamingSidecar:Uint8Array,seconds:number):Uint8Array{
  const visual=encodeProto('Message.StickerMessage',{...sticker,width:512,height:512,isAnimated:true,mimetype:'image/webp'});
  const sound=encodeProto('Message.AudioMessage',{...audio,mimetype:'audio/ogg; codecs=opus',seconds,streamingSidecar});
  return field(134,field(1,field(26,concat(visual,field(26,sound)))));
}
