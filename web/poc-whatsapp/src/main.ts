// SPDX-License-Identifier: MPL-2.0
import QRCode from 'qrcode';
import './style.css';
const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const names:Record<string,string>={wasm:'WASM inicializado',qr:'QR real gerado',connected:'Conta conectada',restored:'Sessão recuperada após atualizar',groups:'Grupos recuperados',text:'Mensagem enviada',webpUpload:'Upload WebP concluído',audioUpload:'Upload OGG concluído',sound:'Figurinha sonora enviada'};
const stages:Record<string,boolean>={},lines:string[]=[];
declare global {interface Window{pilasPocEvidence:()=>{origin:string;path:string;crossOriginIsolated:boolean;stages:Record<string,boolean>;logEntries:number;library:string;bridge:string};}}
window.pilasPocEvidence=()=>({origin:location.origin,path:location.pathname,crossOriginIsolated,stages:{...stages},logEntries:lines.length,library:'0.4.1',bridge:'0.28.0'});
const render=()=>{$('stages').replaceChildren(...Object.entries(names).map(([key,label])=>{const li=document.createElement('li');li.textContent=`${stages[key]?'✓':'○'} ${label}`;li.className=stages[key]?'passed':'';return li;}));};
const log=(message:string,details?:unknown)=>{const line=`${new Date().toISOString()} ${message}${details?' '+JSON.stringify(details):''}`;lines.push(line);if(lines.length>500)lines.shift();$('log').textContent=lines.join('\n');$('log').scrollTop=$('log').scrollHeight;};
let worker:Worker;
function startWorker(){
  worker=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});
  worker.onmessage=async({data:{type,data}})=>{
    if(type==='log')log(data.message,data.details);
    if(type==='stage'){Object.assign(stages,data);render();}
    if(type==='qr'){await QRCode.toCanvas($<HTMLCanvasElement>('qr'),data,{width:300});$('qr').hidden=false;$('qrHint').textContent='No celular de teste, abra Aparelhos conectados e escaneie este QR.';}
    if(type==='connection'){$('status').textContent=`Conexão: ${data}`;if(data==='open'){$('qr').hidden=true;$('qrHint').textContent='Conta conectada. Os testes de envio ainda precisam ser executados.';localStorage.setItem('pilas-poc-autoconnect','1');}if(data==='close'){$('qr').hidden=true;$('qrHint').textContent='Conexão encerrada. Gere um novo QR antes de escanear.';}}
    if(type==='groups'||type==='chats')for(const item of data){if(!item.id)continue;let option=[...$<HTMLSelectElement>('recipient').options].find(o=>o.value===item.id);if(!option){option=document.createElement('option');option.value=item.id;$('recipient').append(option);}option.textContent=item.name||item.id;}
    if(type==='error'){$('status').textContent=`Falha em ${data.command}: ${data.message}`;}
  };
  worker.onerror=event=>{log('Erro no Worker.',{message:event.message});$('status').textContent='O Worker falhou. Consulte o diagnóstico.';};
}
const command=(command:string,data?:unknown)=>worker.postMessage({command,data});
startWorker();render();$('status').textContent='Aguardando inicialização e conexão reais.';
$('initialize').onclick=()=>command('initialize');
$('connect').onclick=()=>command('connect');
$('disconnect').onclick=()=>{localStorage.removeItem('pilas-poc-autoconnect');command('disconnect');};
$('groups').onclick=()=>command('groups');
$('sendText').onclick=()=>command('sendText',{recipient:$<HTMLSelectElement>('recipient').value,text:$<HTMLInputElement>('text').value});
$('sendSound').onclick=async()=>{
  const visual=$<HTMLInputElement>('webp').files?.[0],audio=$<HTMLInputElement>('ogg').files?.[0];
  if(!visual||!audio){$('status').textContent='Escolha WebP e OGG para o teste.';return;}
  if(visual.size>1_000_000||audio.size>16*1024*1024){$('status').textContent='Os arquivos ultrapassam os limites do teste.';return;}
  const webp=await visual.arrayBuffer(),ogg=await audio.arrayBuffer();
  command('sendSound',{recipient:$<HTMLSelectElement>('recipient').value,webp,ogg,seconds:Number($<HTMLInputElement>('seconds').value)});
};
$('clear').onclick=async()=>{
  worker.terminate();localStorage.removeItem('pilas-poc-autoconnect');
  const req=indexedDB.deleteDatabase('figurinhas-pilas-whatsapp-poc-v1');
  req.onsuccess=()=>{for(const key of Object.keys(stages))delete stages[key];render();$('qr').hidden=true;$('status').textContent='Dados locais apagados.';log('Sessão local removida por ação explícita.');startWorker();};
  req.onerror=()=>{$('status').textContent='Não consegui apagar o IndexedDB.';startWorker();};
  req.onblocked=()=>{$('status').textContent='Feche as outras abas desta prova para apagar os dados.';};
};
$('copy').onclick=()=>navigator.clipboard.writeText(lines.join('\n'));
if(localStorage.getItem('pilas-poc-autoconnect')==='1')command('connect');
