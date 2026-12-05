// SPDX-License-Identifier: MPL-2.0
// Fonte: oxidezap/whatsapp-rust/src/version.rs — a revisão www publicada no SDK da Meta.
const SDK='https://connect.facebook.net/en_US/sdk.js';
export async function officialVersion():Promise<{version:[number,number,number];source:string}>{
  const response=await fetch(SDK,{credentials:'omit',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error(`A fonte oficial de versão respondeu ${response.status}.`);
  const script=await response.text();
  const pattern=/"JSSDKRuntimeConfig"\s*:\s*\{/g;
  for(const match of script.matchAll(pattern)){
    const start=match.index!+match[0].length-1;let depth=1,quoted=false,escaped=false;
    for(let at=start+1;at<script.length&&at<start+50000;at++){
      const char=script[at];if(escaped){escaped=false;continue;}if(char==='\\'){escaped=true;continue;}if(char==='"'){quoted=!quoted;continue;}if(quoted)continue;
      if(char==='{')depth++;if(char==='}'&&--depth===0){
        const config=JSON.parse(script.slice(start,at+1));const revision=Number(config.revision);
        if(Number.isSafeInteger(revision)&&revision>0&&revision<=0xffffffff)return{version:[2,3000,revision],source:SDK};break;
      }
    }
  }
  throw new Error('A revisão não foi encontrada no SDK oficial da Meta.');
}
