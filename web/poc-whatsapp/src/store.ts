// SPDX-License-Identifier: MPL-2.0
import type { HostStoreCallbacks } from '@oxidezap/baileyrs/host';
import { atomicCallbacks, rowKey } from '@oxidezap/baileyrs/lib/Utils/atomic-store.js';
export const DB_NAME = 'figurinhas-pilas-whatsapp-poc-v1';
const request = <T>(value: IDBRequest<T>) => new Promise<T>((resolve,reject)=>{value.onsuccess=()=>resolve(value.result);value.onerror=()=>reject(value.error);});
export async function persistentStore(onDeviceCommit:()=>void=()=>{}): Promise<HostStoreCallbacks> {
  const opening = indexedDB.open(DB_NAME,1);
  opening.onupgradeneeded=()=>opening.result.createObjectStore('rows');
  const db = await request(opening);
  const transaction = (change:(rows:Map<string,Uint8Array>)=>void) => new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('rows','readwrite'), store=tx.objectStore('rows');
    const keys=store.getAllKeys(), values=store.getAll(); let loaded=0;
    const apply=()=>{if(++loaded!==2)return;try{
      const rows=new Map<string,Uint8Array>(keys.result.map((key,i)=>[String(key),new Uint8Array(values.result[i])]));
      change(rows);store.clear();for(const [key,value] of rows)store.put(value.slice(),key);
    }catch(error){tx.abort();reject(error);}};
    keys.onsuccess=apply;values.onsuccess=apply;
    tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error??new Error('Persistência local interrompida.'));
  });
  const write=(action:(store:IDBObjectStore)=>void)=>new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('rows','readwrite');action(tx.objectStore('rows'));
    tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
  });
  const store:HostStoreCallbacks={
    ...atomicCallbacks(transaction),
    get:async(namespace,key)=>{
      const value=await request(db.transaction('rows').objectStore('rows').get(rowKey(namespace,key)));
      return value===undefined?null:new Uint8Array(value).slice();
    },
    set:async(namespace,key,value)=>{await write(rows=>{rows.put(Uint8Array.from(value),rowKey(namespace,key));});if(namespace==='device')onDeviceCommit();},
    delete:(namespace,key)=>write(rows=>{rows.delete(rowKey(namespace,key));}),
    listKeys:async(namespace,prefix)=>{
      const keys=await request(db.transaction('rows').objectStore('rows').getAllKeys());
      return keys.flatMap(raw=>{const [ns,key]=JSON.parse(String(raw));return ns===namespace&&(!prefix||key.startsWith(prefix))?[key]:[];});
    },
    capabilities:{enumerate:true,batch:false,prefixDelete:false},
    flush:async()=>{},
  };
  return store;
}
export async function clearSession():Promise<void>{
  await new Promise<void>((resolve,reject)=>{const req=indexedDB.deleteDatabase(DB_NAME);req.onsuccess=()=>resolve();req.onerror=()=>reject(req.error);req.onblocked=()=>reject(new Error('Feche outras abas do teste antes de apagar a sessão.'));});
}
