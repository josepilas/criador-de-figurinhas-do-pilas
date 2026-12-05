// SPDX-License-Identifier: MPL-2.0
import makeWASocket,{createAuthenticationState,setLoggerSink,type HostWASocket} from '@oxidezap/baileyrs/host';
import {initSync,type WasmWhatsAppClient} from '@oxidezap/whatsapp-rust-bridge/host';
import wasmUrl from '@oxidezap/whatsapp-rust-bridge/wasm?url';
import {persistentStore} from './store';
import {sidecar,soundEnvelope} from './sound';
import {officialVersion} from './version';
const send=(type:string,data:unknown)=>postMessage({type,data});
const log=(message:string,details?:unknown)=>send('log',{at:new Date().toISOString(),message,details});
let socket:HostWASocket|undefined, initialized=false,phase:'offline'|'connecting'|'open'='offline',generation=0,desired=false,retries=0;
let initializePromise:Promise<void>|undefined,storePromise:ReturnType<typeof persistentStore>|undefined,reconnectTimer:ReturnType<typeof setTimeout>|undefined,releaseLock:(()=>void)|undefined;
let lockOwner=0;
const releaseSessionLock=(owner?:number)=>{if(owner!==undefined&&owner!==lockOwner)return;releaseLock?.();releaseLock=undefined;};
const safeError=(error:unknown)=>(error instanceof Error?error.message:String(error))
  .replace(/([?&](?:auth|token|key)\s*=)[^&\s]+/gi,'$1[omitido]')
  .replace(/(Bearer\s+)[^\s]+/gi,'$1[omitido]')
  .replace(/(["']?(?:password|token|secret|creds|auth|qr)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,'$1[omitido]')
  .replace(/[A-Za-z0-9_+/=-]{48,}/g,'[omitido]').slice(0,500);
const logger:any={level:'silent',child(){return this;},trace(){},debug(){},info(){},warn(){},error(){},fatal(){}};
const nativeFetch=globalThis.fetch.bind(globalThis);
globalThis.fetch=async(input,init)=>{
  const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,location.href);
  if(url.origin!==location.origin)log('HTTP externo iniciado.',{host:url.hostname,path:url.pathname,method:init?.method??'GET'});
  try{const response=await nativeFetch(input,init);if(url.origin!==location.origin)log('HTTP externo respondeu.',{host:url.hostname,status:response.status,type:response.type});return response;}
  catch(error){log('HTTP externo falhou no navegador.',{host:url.hostname,name:error instanceof Error?error.name:'Error'});throw error;}
};
const NativeWebSocket=globalThis.WebSocket;
globalThis.WebSocket=class extends NativeWebSocket {
  constructor(url:string|URL,protocols?:string|string[]){super(url,protocols);const host=new URL(url).hostname;log('WebSocket direto iniciado.',{host});this.addEventListener('open',()=>log('WebSocket direto aberto.',{host}));this.addEventListener('error',()=>log('Erro no WebSocket direto.',{host}));this.addEventListener('close',event=>log('WebSocket encerrado.',{host,code:event.code,clean:event.wasClean}));}
};
async function initialize(){
  if(initialized)return;if(initializePromise)return initializePromise;
  initializePromise=(async()=>{
  log('Carregando WASM local.',{library:'baileyrs 0.4.1',bridge:'0.28.0',crossOriginIsolated:globalThis.crossOriginIsolated});
  const response=await fetch(wasmUrl);if(!response.ok)throw new Error('Falha ao carregar WASM.');
  const module=await WebAssembly.compile(await response.arrayBuffer());initSync({module});setLoggerSink(()=>{});
  initialized=true;log('WASM inicializado no Worker sem recursos de Node.js.');send('stage',{wasm:true});
  })();try{await initializePromise;}finally{initializePromise=undefined;}
}
async function connect(restoreAfterNavigation=false){
  if(phase!=='offline'){log('Conexão já está ativa ou sendo preparada.');return;}
  phase='connecting';desired=true;const current=++generation;
  try{
  await initialize();if(current!==generation)return;
  if(!releaseLock){
    if(!navigator.locks)throw new Error('Este navegador não oferece Web Locks para proteger a sessão contra duas abas simultâneas.');
    await new Promise<void>((resolve,reject)=>{
      void navigator.locks.request('figurinhas-pilas-whatsapp-poc',{ifAvailable:true},async lock=>{
        if(!lock){reject(new Error('A sessão já está aberta em outra aba desta prova.'));return;}
        await new Promise<void>(release=>{releaseLock=release;lockOwner=current;resolve();});
      }).catch(reject);
    });
  }else lockOwner=current;
  if(current!==generation){releaseSessionLock(current);return;}
  if(socket){await socket.end();socket=undefined;}
  log('Abrindo IndexedDB e credenciais locais.');
  storePromise??=persistentStore(()=>log('Estado do dispositivo confirmado em transação IndexedDB.'));
  const auth=await createAuthenticationState(await storePromise);
  if(current!==generation)return;
  log('Estado de autenticação carregado.',{registered:auth.creds.registered});
  const restoring=restoreAfterNavigation&&auth.creds.registered;
  let version:[number,number,number];
  try{const found=await officialVersion();version=found.version;log('Versão obtida da fonte oficial da Meta.',{version,source:found.source});}
  catch(error){version=[2,3000,1056845507];log('Fonte oficial de versão indisponível; usando revisão verificada do aplicativo original.',{version,error:safeError(error)});}
  if(current!==generation)return;
  socket=makeWASocket({auth,logger,version,connectTimeoutMs:30000,defaultQueryTimeoutMs:30000,browser:['Pilas Web','Chrome','1.0']});
  socket.ev.on('connection.update',update=>{
    if(current!==generation)return;
    if(update.qr){send('qr',update.qr);send('stage',{qr:true});log('QR gerado. Aguardando conta de teste.');}
    if(update.connection){log('Estado de conexão.',{state:update.connection});send('connection',update.connection);}
    if(update.connection==='open'){phase='open';retries=0;send('stage',{connected:true,...(restoring?{restored:true}:{})});}
    if(update.connection==='close'){
      phase='offline';const code=(update.lastDisconnect?.error as any)?.output?.statusCode??null;log('Conexão encerrada.',{code});
      if(desired&&code!==401&&code!==440&&auth.creds.registered&&retries<6){const delay=code===515?500:Math.min(30000,1000*2**retries++);log('Reconexão agendada.',{delayMs:delay});reconnectTimer=setTimeout(()=>void connect(restoring).catch(error=>log('Reconexão falhou.',{error:safeError(error)})),delay);}
      else {releaseSessionLock(current);}
    }
  });
  socket.ev.on('creds.update',()=>log('Atualização do espelho de credenciais recebida; os commits locais são registrados separadamente.'));
  socket.ev.on('chats.upsert',(chats:any)=>send('chats',chats.map((chat:any)=>({id:chat.id,name:chat.name??chat.id}))));
  }catch(error){if(current===generation){phase='offline';releaseSessionLock(current);}throw error;}
}
const recipient=(jid:string)=>{
  if(!socket?.isLoggedIn||!socket.user?.id)throw new Error('Autentique a conta de teste primeiro.');
  const result=jid==='self'?socket.user.id.replace(/:\d+@/,'@'):jid;
  if(!/^\d+(?:-\d+)?@(s\.whatsapp\.net|g\.us|lid)$/.test(result))throw new Error('Destino de teste inválido.');return result;
};
onmessage=async event=>{
  const {command,data}=event.data;
  try{
    if(command==='initialize')await initialize();
    if(command==='connect')await connect(data?.restoreAfterNavigation===true);
    if(command==='disconnect'){desired=false;generation++;clearTimeout(reconnectTimer);await socket?.end();socket=undefined;phase='offline';releaseSessionLock();send('connection','close');log('Conexão fechada; sessão local mantida.');}
    if(command==='groups'){
      if(!socket?.isLoggedIn)throw new Error('Conecte primeiro.');
      const groups=await socket.groupFetchAllParticipating() as Record<string,{id:string;subject:string}>;
      send('groups',Object.values(groups).map(group=>({id:group.id,name:group.subject})));send('stage',{groups:true});log('Grupos recuperados.',{count:Object.keys(groups).length});
    }
    if(command==='sendText'){
      if(typeof data?.text!=='string'||!data.text.trim()||data.text.length>4096)throw new Error('Informe uma mensagem de teste de até 4.096 caracteres.');
      const jid=recipient(data.recipient);log('Enviando mensagem de teste após ação explícita.');
      await socket!.sendMessage(jid,{text:data.text});send('stage',{text:true});log('Mensagem de teste enviada.');
    }
    if(command==='sendSound'){
      if(!Number.isInteger(data?.seconds)||data.seconds<1||data.seconds>30)throw new Error('A duração do teste deve ser de 1 a 30 segundos inteiros.');
      if(!(data.webp instanceof ArrayBuffer)||!(data.ogg instanceof ArrayBuffer)||data.webp.byteLength>1_000_000||data.ogg.byteLength>16*1024*1024)throw new Error('Arquivos inválidos ou acima dos limites do teste.');
      const jid=recipient(data.recipient),client=socket!.waClient as WasmWhatsAppClient;
      log('Upload direto do WebP.');const visual=await client.uploadMedia(new Uint8Array(data.webp),'sticker');send('stage',{webpUpload:true});
      log('Upload direto do OGG.');const audio=await client.uploadMedia(new Uint8Array(data.ogg),'audio');send('stage',{audioUpload:true});
      const stream=await sidecar(new Uint8Array(data.ogg),audio);
      const wire=soundEnvelope(visual,audio,stream,data.seconds);
      log('Envelope sonoro 134 → 1 → 26 → 26 montado.',{bytes:wire.length,sidecarBytes:stream.length});
      await client.relayMessageBytes(jid,wire);send('stage',{sound:true});log('Figurinha sonora enviada pelo transporte direto.');
    }
  }catch(error){const message=safeError(error);log('Falha na operação.',{command,error:message});send('error',{command,message});}
  finally{send('complete',{command});}
};
