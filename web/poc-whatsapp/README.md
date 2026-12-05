# Prova de conceito estática do WhatsApp

Parte da migração do **Figurinhas do Pilas**, de **José Pilas**. Esta página é
independente do editor e não declara a migração completa: os testes com conta,
grupos e envio real são gates obrigatórios ainda dependentes de autenticação.

## Arquitetura

- Interface estática TypeScript e QR Code renderizado localmente.
- Worker de módulo com `@oxidezap/baileyrs/host` **0.4.1** e
  `@oxidezap/whatsapp-rust-bridge/host` **0.28.0**.
- WASM publicado como arquivo estático da própria aplicação. Não precisa de
  `SharedArrayBuffer`, COOP/COEP, filesystem, serviços Node ou ponte.
- `WebSocket`, `fetch` e WebCrypto nativos. As instrumentações registram somente
  host/caminho/status, sem mudar headers, TLS, Origin ou regras de CORS.
- Sessão em IndexedDB; callbacks atômicos são executados em transações readwrite.
  Falhas de leitura e commit são propagadas. Web Locks impedem duas instâncias
  desta prova de escreverem uma sessão simultaneamente.
- Reconexão limitada para uma conta já autenticada; código 515 permite reinício
  após o pareamento. Desconectar preserva os dados. Apagar dados locais encerra
  o Worker e remove somente a base desta prova.
- Envio sonoro adapta o envelope **134 → 1 → 26 → 26** e o streamingSidecar do
  projeto original para Uint8Array/WebCrypto. Nenhum envio é feito automaticamente.

## Evidências verificadas em 5 de dezembro de 2026

Teste em **Microsoft Edge real**, com dist servido como arquivos estáticos em
localhost, sem headers especiais e com `crossOriginIsolated === false`:

| Gate | Resultado |
| --- | --- |
| Build TypeScript e Vite | Passou |
| WASM inicializado no Worker | Passou |
| WebSocket direto `wss://web.whatsapp.com/ws/chat` | Abriu |
| Versão atual consultada no navegador na fonte oficial da Meta | HTTP 200, resposta CORS legível |
| Noise/pareamento e QR real | QR gerado |
| Conta de teste autenticada | Pendente de escanear QR |
| Sessão autenticada após atualizar | Pendente de conta de teste |
| Recuperação de grupos | Pendente de conta de teste |
| Envio real de texto | Pendente de conta de teste e ação explícita |
| Upload WebP/OGG, preflight CORS e figurinha sonora recebida | Pendente de conta de teste e ação explícita |
| URL HTTPS do GitHub Pages | Validação separada necessária após publicar |

O primeiro teste usou a versão padrão antiga do baileyrs e recebeu código 405.
A consulta browser-native a `https://connect.facebook.net/en_US/sdk.js`, seguindo
o parser de revisão de `whatsapp-rust`, encontrou `[2,3000,1057494323]` e o QR foi
gerado. Se essa fonte estiver bloqueada por um bloqueador, há um fallback explícito
para a revisão verificada `[2,3000,1056845507]` do aplicativo original. O fallback
é registrado; sua validade futura não é garantida.

**QR não equivale a conta conectada ou envio funcionando.** O próprio client
upstream lista o preflight de upload de mídia como ainda não verificado com uma
conta real; esta prova mantém esse gate aberto até medir a operação.

`window.pilasPocEvidence()` fornece apenas flags, contagens e versões para testes
da página publicada. Nunca inclui QR, credenciais, chaves, nomes ou JIDs.

## Testes automatizados

`npm test` executa dois testes de protocolo com valores sintéticos:

1. Sidecar WebCrypto confere byte a byte com a referência Node AES-CBC/HMAC do
   projeto para arquivos menores, iguais e maiores que blocos de 64 KiB.
2. O codec protobuf **realmente distribuído** reconhece e conserva os campos
   134/1/26/26 e o sidecar no roundtrip decode/encode.

Isso não prova envio nem reprodução no celular. A bridge Rust decodifica antes
de enviar: seu schema pinado já conhece `audioStickerMessage = 134` e
`StickerMessage.audioMessage = 26`. Campos futuros desconhecidos não têm
preservação genérica, portanto não se deve generalizar o resultado para qualquer
envelope novo. É necessário validar também os outros dispositivos da conta.

## Build para os mantenedores

```sh
npm ci
npm test
npm run build
```

Publique o conteúdo de `dist/` como arquivos estáticos. `base: './'` e Workers ES
mantêm WASM e scripts compatíveis com subpastas no GitHub Pages. Nenhuma instalação
é exigida de quem acessa a página publicada. O comando `npm run preview` serve
somente para desenvolvimento e teste do mantenedor, sem API ou bridge.

## Segurança e privacidade

Use conta e destino de teste. Dados de autenticação permanecem no IndexedDB do
navegador; logs não capturam o protocolo bruto, QR, credenciais ou chaves.
Aplicações executadas na mesma origem podem alcançar esse armazenamento: no
GitHub Pages, outros projetos do mesmo usuário compartilham a origem. Este é um
cliente não oficial e a conta pode sofrer desconexões ou restrições. Apagar os
dados locais não promete revogar o aparelho no servidor; confira os aparelhos
conectados no celular.

## Fontes auditadas

- [baileyrs](https://github.com/oxidezap/baileyrs), commit
  `27b85d1a3846d06347f2d047a6771bb1a0a5eff2` e pacote npm 0.4.1.
- [client](https://github.com/oxidezap/client), commit
  `429db1a2ee734f929f5e88e195c38aa9b1669399`, especialmente `docs/web.md` e
  o gate de upload em `docs/roadmap.md`.
- [bridge](https://github.com/oxidezap/whatsapp-rust-bridge), pacote 0.28.0,
  entrada `/host`, contrato de persistência e relay gerado.
- [whatsapp-rust](https://github.com/oxidezap/whatsapp-rust), revisão dependente
  `d1e0791fa3722f9d1664cefc4b0d51beef104aa0`, protobuf e parser de versão.

Projeto sob **MPL 2.0**, mantendo os créditos MIT de origem no repositório principal.
baileyrs e bridge são dependências MIT; QRCode também mantém sua licença upstream.
