# Prova de conceito estática do WhatsApp

Parte da migração do **Figurinhas do Pilas**, de **José Pilas**. Esta página é
independente do editor e não declara a migração completa. O usuário confirmou
conexão no Brave e recebimento de texto em **Você mesmo**; os testes restantes de
sessão, destinos e figurinha sonora continuam obrigatórios.

## Arquitetura

- Interface estática TypeScript e QR Code renderizado localmente.
- Worker de módulo com `@oxidezap/baileyrs/host` **0.4.1** e
  `@oxidezap/whatsapp-rust-bridge/host` **0.28.0**.
- WASM estático da própria aplicação, sem SharedArrayBuffer, COOP/COEP,
  filesystem, serviço Node ou ponte.
- WebSocket, fetch e WebCrypto nativos. A instrumentação registra somente
  host/caminho/status, sem mudar headers, TLS, Origin ou regras de CORS.
- Sessão em IndexedDB, callbacks atômicos em transações readwrite e falhas de
  leitura/commit propagadas. Web Locks protegem contra duas abas simultâneas.
- Reconexão limitada; código 515 permite reinício após pareamento. Desconectar
  preserva os dados. Apagar dados locais remove somente a base desta prova.
- Envio sonoro adapta o envelope **134 → 1 → 26 → 26** e o streamingSidecar do
  projeto original para Uint8Array/WebCrypto. Nenhum envio é automático.

## Evidências observadas pela automação em 5 de dezembro de 2026

Testes em Microsoft Edge real, primeiro com dist estático em localhost, depois
na [URL HTTPS do Pages](https://josepilas.github.io/figurinhas-pilas/poc-whatsapp/).
Sem headers especiais e com `crossOriginIsolated === false`:

| Operação | Resultado |
| --- | --- |
| Build TypeScript e Vite | Passou |
| WASM inicializado no Worker | Passou |
| WebSocket direto `wss://web.whatsapp.com/ws/chat` | Abriu |
| Versão consultada na fonte oficial da Meta | HTTP 200, resposta CORS legível |
| Pareamento e QR real | QR gerado |
| URL HTTPS publicada | WASM e QR real, sem requisições a localhost |

O padrão antigo do baileyrs recebeu código 405. A consulta browser-native a
`https://connect.facebook.net/en_US/sdk.js`, seguindo o parser de whatsapp-rust,
encontrou `[2,3000,1057494323]` e permitiu gerar QR. Se a fonte estiver bloqueada,
há fallback explícito para `[2,3000,1056845507]`, revisão verificada do aplicativo
original. O fallback é registrado; sua validade futura não é garantida.

## Confirmação humana posterior no Brave

O usuário informou que conectou no Brave e recebeu o texto de teste em Você
mesmo. Também relatou grupos e contatos misturados. A automação não observou
essa sessão nem o recebimento; esta evidência é atribuída ao relato do usuário.

O seletor agora classifica pelo domínio JID, separa grupos e contatos, permite
filtrar e preserva a seleção nas atualizações. A classificação e a interface
foram verificadas com dados sintéticos; ainda falta conferir a lista real.

| Operação real | Estado atual |
| --- | --- |
| Autenticação no Brave | Confirmada pelo usuário |
| Texto recebido em Você mesmo | Confirmado pelo usuário; não comprova envio a grupo |
| Grupos e contatos separados | Correção verificada com eventos sintéticos; aguarda conferência real |
| Sessão autenticada após atualizar | Pendente de teste específico |
| Upload WebP/OGG e CORS autenticado do CDN | Ainda sem evidência de teste autenticado |
| Figurinha sonora e reprodução conjunta | Pendente de teste real no destinatário e aparelhos relevantes |
| Desconectar preservando a sessão | Pendente de teste específico |
| Apagar dados locais | Pendente; não equivale a revogar o aparelho no servidor |

QR não comprova autenticação; texto não exercita upload. O client upstream também
mantém o preflight de mídia como não verificado com conta real. A arquitetura
completa e a migração continuam não concluídas.

`window.pilasPocEvidence()` fornece somente flags, contagens e versões, sem QR,
credenciais, chaves, nomes ou JIDs.

## Testes automatizados

`npm test` executa nove testes sintéticos: sete de classificação por JID,
deduplicação, preservação de nomes, exclusão de status/broadcast/newsletters,
ordenação e integridade das partições, além destes dois testes de protocolo:

1. Sidecar WebCrypto confere byte a byte com a referência Node AES-CBC/HMAC para
   arquivos menores, iguais e maiores que blocos de 64 KiB.
2. O codec protobuf realmente distribuído reconhece e conserva os campos
   134/1/26/26 e o sidecar no roundtrip decode/encode.

O schema Rust pinado conhece `audioStickerMessage = 134` e
`StickerMessage.audioMessage = 26`. Campos futuros desconhecidos não têm
preservação genérica: este resultado não se aplica a qualquer envelope novo.

A interface foi verificada em Edge isolado: filtros de grupos/contatos, seleção
preservada após eventos, aviso ao voltar a Você mesmo pelo filtro, carregamento
da amostra sem envio automático, substituição por arquivos manuais e layout
móvel sem rolagem horizontal. Esses testes usam Worker simulado e não comprovam
transporte ou recebimento de mídia.

## Próximo teste real: sessão e figurinha sonora

1. Atualize a página no navegador já conectado. A etapa de sessão recuperada só
   conta quando uma nova página usa credenciais já registradas e conecta. O
   reinício após o primeiro QR não conta como atualização da página.
2. Clique em **Recuperar grupos reais** e confira **Somente grupos** e **Somente
   contatos**. Mantenha **Você mesmo** para os envios autorizados de teste.
3. Clique em **Carregar exemplo de 3 segundos**. A página valida o par sintético
   WebP 512×512 + Opus mono e mostra as prévias, sem enviar nada.
4. Clique em **Enviar figurinha sonora de teste**. Confira upload WebP, upload
   OGG e transporte, além de animação e áudio reproduzindo juntos no WhatsApp.
   Transporte concluído não prova reprodução no destinatário.
5. Se falhar, copie o diagnóstico seguro. Não envie QR, chaves ou IndexedDB.
   A investigação não utiliza proxy, backend ou relaxamento de CORS/TLS.

Os arquivos públicos e seus hashes estão em
[`public/samples/README.md`](public/samples/README.md).

Esta interface de prova é temporária. A aplicação final reutilizará a interface
original de `estudio/public/`: editor, timeline, recorte, modo avançado,
biblioteca, prévias e log retrátil, conforme solicitado pelo usuário.

## Build para mantenedores

```sh
npm ci
npm test
npm run build
```

Publique `dist/` como arquivos estáticos. `base: './'` e Workers ES mantêm WASM
e scripts compatíveis com subpastas. Não há instalação para quem acessa a página.
`npm run preview` serve somente ao desenvolvimento, sem API ou bridge.

## Segurança e privacidade

Use conta e destino de teste. Autenticação permanece no IndexedDB; logs não
capturam protocolo bruto, QR, credenciais ou chaves. O armazenamento é isolado
por origem, não caminho: outros projetos em josepilas.github.io compartilham a
origem. Use navegador confiável. Este cliente não oficial pode sofrer
desconexões ou restrições. Apagar dados locais não promete revogar o aparelho no
servidor; confira os aparelhos conectados no celular.

## Fontes auditadas

- [baileyrs](https://github.com/oxidezap/baileyrs), commit
  `27b85d1a3846d06347f2d047a6771bb1a0a5eff2`, npm 0.4.1.
- [client](https://github.com/oxidezap/client), commit
  `429db1a2ee734f929f5e88e195c38aa9b1669399`, docs/web.md e docs/roadmap.md.
- [bridge](https://github.com/oxidezap/whatsapp-rust-bridge), pacote 0.28.0,
  entrada /host, persistência e relay gerado.
- [whatsapp-rust](https://github.com/oxidezap/whatsapp-rust), revisão
  `d1e0791fa3722f9d1664cefc4b0d51beef104aa0`, protobuf e parser de versão.

**MPL 2.0**, mantendo os créditos MIT de origem. Baileyrs, bridge e QRCode mantêm
suas licenças upstream no artefato publicado.
