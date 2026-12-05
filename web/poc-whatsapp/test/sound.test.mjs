// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createCipheriv,createHash,createHmac} from 'node:crypto';
import {initSync,decodeProto,encodeProto} from '@oxidezap/whatsapp-rust-bridge/host';
import {getMediaKeys} from '@oxidezap/baileyrs/host';
import {sidecar,soundEnvelope} from '../src/sound.ts';
initSync({module:readFileSync(new URL(import.meta.resolve('@oxidezap/whatsapp-rust-bridge/wasm')))});
test('sidecar WebCrypto confere byte a byte com a referência AES-CBC/HMAC do projeto',async()=>{
  const mediaKey=Uint8Array.from({length:32},(_,i)=>i+1);
  for(const size of [17,65536,65553,131101]){
    const audio=Uint8Array.from({length:size},(_,i)=>i%251);
    const {iv,cipherKey,macKey}=await getMediaKeys(mediaKey,'audio');
    const cipher=createCipheriv('aes-256-cbc',cipherKey,iv),encrypted=Buffer.concat([cipher.update(audio),cipher.final()]);
    const mac=createHmac('sha256',macKey).update(iv).update(encrypted).digest().subarray(0,10);
    const fileEncSha256=createHash('sha256').update(encrypted).update(mac).digest();
    const expected=[];for(let start=0;start<encrypted.length;start+=65536)expected.push(createHmac('sha256',macKey).update(start===0?iv:encrypted.subarray(start-16,start)).update(encrypted.subarray(start,start+65536)).digest().subarray(0,10));
    assert.deepEqual(Buffer.from(await sidecar(audio,{mediaKey,fileEncSha256})),Buffer.concat(expected));
    await assert.rejects(sidecar(audio,{mediaKey,fileEncSha256:new Uint8Array(32)}),/não corresponde/);
  }
});
test('envelope sonoro mantém os campos 134/1/26/26 no codec protobuf efetivamente distribuído',()=>{
  const upload={url:'https://mmg.whatsapp.net/test',directPath:'/test',mediaKey:new Uint8Array(32).fill(1),fileSha256:new Uint8Array(32).fill(2),fileEncSha256:new Uint8Array(32).fill(3),fileLength:20};
  const wire=soundEnvelope(upload,upload,new Uint8Array(10).fill(4),3);
  const decoded=decodeProto('Message',wire);
  const sticker=decoded.audioStickerMessage?.message?.stickerMessage;
  assert.ok(sticker,'codec distribuído não reconheceu o wrapper sonoro');
  assert.equal(sticker.width,512);assert.equal(sticker.height,512);assert.equal(sticker.isAnimated,true);
  assert.equal(sticker.audioMessage?.seconds,3);
  assert.deepEqual(sticker.audioMessage?.streamingSidecar,new Uint8Array(10).fill(4));
  const roundtrip=decodeProto('Message',encodeProto('Message',decoded));
  assert.deepEqual(roundtrip.audioStickerMessage.message.stickerMessage.audioMessage.streamingSidecar,new Uint8Array(10).fill(4));
});
