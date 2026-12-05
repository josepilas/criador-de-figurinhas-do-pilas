# Auditoria da migração para o navegador

Base auditada: versão 0.2.0, commit `1f324f8b9e6a027bf1881afbbadeddbcdc4225b3`. Revisão de código em 5 de dezembro de 2026. Autoria do aplicativo: **JOSÉ PILAS**.

Esta auditoria identifica o que precisa ser preservado e adaptado. **Não comprova a viabilidade completa da migração.** A autenticação, a consulta de grupos e o envio sonoro por uma página estática precisam passar pela prova de conceito real antes da integração do editor. Compilar WASM ou encontrar um método nos tipos não satisfaz esse requisito.

Não foram lidos arquivos de credenciais, configuração privada, biblioteca ou mídia do usuário. A análise usa código-fonte, contratos e testes do projeto.

## Fluxo existente

1. `estudio/public/app.js` recebe um vídeo pela interface e o envia ao servidor local.
2. `estudio/lib/media.ts` grava o original, analisa a mídia e reutiliza um MP4 compatível ou cria uma prévia.
3. O editor mantém trecho e recorte normalizado. `createStickerFromUpload` valida os controles e chama o núcleo de conversão.
4. O núcleo prepara OGG/Opus e WebP, confere tamanho/duração e grava a biblioteca como um par de arquivos.
5. `WhatsAppStudio` autentica com Baileys, consulta grupos e envia as duas mídias no envelope sonoro especial.

O HTML/CSS e boa parte da interação já são código de navegador. O processamento, o armazenamento e o WhatsApp dependem do processo Node local. Hospedar apenas `estudio/public/` no Pages deixaria todos os caminhos `/api/*` sem implementação.

## Inventário de preservação

| Funcionalidade | Implementação atual | Adaptação necessária | Teste de aceitação web |
| --- | --- | --- | --- |
| Editor, abas e visual | `estudio/public/index.html`, `style.css`, `app.js` | Manter DOM, acessibilidade e aparência; trocar chamadas HTTP por serviços TypeScript locais | Mesmos controles, teclado e layout móvel, sem requisições a localhost ou a uma API do projeto |
| Importação de vídeo | `media.ts`: upload por stream, análise e prévia | Receber `File`/`Blob`; analisar no Worker; usar URL de objeto para a prévia | MP4 compatível abre sem segunda conversão; formato não reproduzível ganha prévia local |
| Informações da fonte | `finishUpload`: resolução orientada, FPS, áudio e duração | Distinguir metadados da fonte e da prévia, inclusive rotação | Fonte rotacionada e prévia reduzida mostram dimensões corretas; FPS fracionário preservado |
| Trecho | `renderTimeline`, `beginTimelineDrag`, `createStickerFromUpload` | Reutilizar limites de 0,2 s a 30 s e coordenadas em segundos | Arrastar início/fim e mover o trecho não muda sua duração inadvertidamente |
| Recorte e enquadramento | `buildCrop`, `advancedFramingFilter` | Conservar coordenadas relativas, `cortar`/`inteiro`, proporção e bordas transparentes | O quadro final corresponde à prévia; o canvas continua 512×512 |
| Opções avançadas | `advanced.ts`, agora separado em `advanced-options.ts` | Reutilizar validação e construção de filtros; isolar executor WASM | Manual respeita qualidade/FPS; recolher o painel mantém ajustes; valores inválidos falham claramente |
| Manual e sem perdas | `encodeAdvanced` | Executar os mesmos filtros e opções em um core com os codecs necessários | Sem ajuste oculto; lossless não passa a lossy quando estoura o orçamento; comparação de pixels RGB |
| Compressão inteligente | `frame-priority.ts` | Portar busca, caches, fases de qualidade/fluidez, estimativa e confirmação integral | Clip leve usa q100; mínimo explícito é respeitado; resultado final com EXIF cabe no orçamento |
| Qualidade visual | `visual-quality.ts` | Executar SSIM e saturação no WASM ou adaptar a medição com equivalência demonstrada | Detecta perda forte de cor/estrutura e mantém aceitação dos mesmos casos de referência |
| Metadados de figurinha | `webp.ts`, `metadata.ts` | Trocar `Buffer` por `Uint8Array`/`DataView` e UUID nativo do navegador | Nome, autor, emojis e EXIF continuam legíveis; opção de preservar o original mantém seus bytes |
| WebP + OGG prontos | `import-pair.ts`, `pair-media.ts` | Manter regras do par; substituir caminhos/ffprobe pela análise local | Prioridade figurinha mantém WebP; prioridade áudio mantém OGG compatível e ajusta a animação |
| Linha do tempo WebP | `webp-timeline.ts` | Portar leitura/escrita RIFF sem reencodar VP8/VP8L/ALPH | 20 s + áudio 30 s vira ciclo completo + início; pixels e bitstreams preservados |
| Áudio | `extractAudio`, `audioInfo`, `oggOpusDurationMs` | Manter Opus, correção de timestamps, fades e opções avançadas; parser Ogg em bytes | Som sincronizado; Opus de 30 s não é recusado pelo pre-skip; corte e silêncio têm duração correta |
| Biblioteca | `library.ts`: pares `.webp`/`.ogg`, cache e ordenação | Transações IndexedDB para metadados e Blobs; OPFS opcional para arquivos grandes | Atualizar a página mantém imagem, som, nome/autor, ordem e seleção válida |
| Prévia e miniatura | Modal e `ensureThumb` | URLs de objeto com ciclo de vida explícito; extração do primeiro quadro local | Prévia anima e toca; miniatura representa o primeiro quadro; URLs são revogadas após uso |
| Log retrátil | `operation-log.ts` e painel em `app.js` | Buffer de eventos local e eventos dos Workers, sem polling HTTP | Etapas aparecem em tempo real e continuam registradas com painel fechado; copiar/limpar funcionam |
| Autenticação e sessão | `WhatsAppStudio`, `useMultiFileAuthState` | Adaptador da biblioteca WASM e armazenamento transacional no navegador | QR real, estado conectado e recuperação da sessão após reload sem novo QR |
| Grupos e permissões | `listRecipients`, `fetchRecipients`, `send` | Preservar cache, timeout, exclusão de contêiner de comunidade e conferência de participação/admin | Lista real e atualizada; grupo indisponível não vira envio para si mesmo |
| Conversas individuais | Não há descoberta na interface atual: somente `self` e grupos | Acrescentar recuperação/armazenamento de chats caso a biblioteca ofereça os eventos e consultas necessários | Uma conversa real pode ser selecionada e usada sem inserir um destino escondido |
| Envio sonoro direto | `sound-sticker.ts` e `WhatsAppStudio.send` | Upload direto, criptografia, sidecar e envelope especial compatíveis com o adaptador web | Mensagem recebida contém animação **e som reproduzível**, inclusive na cópia dos aparelhos vinculados |
| Desconectar e apagar sessão | `disconnect`, `logout`, `setAutoConnect` | Diferenciar fechar transporte, desvincular e apagar dados locais; impedir reconexão atrasada | Desconectar conserva credenciais; apagar as remove sem apagar a biblioteca |
| Distribuição | Inicializadores e servidor Node | Build estático, arquivos WASM/Workers e publicação Pages | A URL publicada funciona em perfil limpo, sem processos auxiliares nem instalação |

## Algoritmos que não devem ser descartados

### Escolha da compressão

`encodeFramePriority` não é apenas uma lista de qualidades. Ele contém:

- fast path para qualidade máxima quando o arquivo já cabe;
- três janelas de até 0,4 s do começo, meio e fim;
- estimativa baseada na duração real do WebP amostrado e no custo dos metadados;
- cache por FPS, detalhe e qualidade e cache das medições visuais;
- prioridade padrão em imagem: primeiro q45 ou mais e detalhe de pelo menos 256 px, depois recuperação quando permitida;
- prioridade opcional em FPS, teto de qualidade e mínimo explícito;
- ordenação por estrutura/cor, nova ordenação após ajuste do tamanho real e polimento com o espaço restante;
- confirmação do arquivo completo, e não somente da estimativa.

Os níveis de detalhe são `512, 384, 320, 256, 224, 192, 160, 128`. A taxa nativa é conservada até 60 fps; a busca usa degraus inferiores quando necessário. Esses valores são comportamento existente, não uma justificativa para substituir o algoritmo por um preset único no WASM.

A execução nativa usa duas amostras concorrentes e áudio em paralelo. Em um único core FFmpeg.wasm, comandos devem ser serializados ou receber instâncias realmente independentes. Portar a política de busca não exige replicar uma concorrência que corrompa o filesystem virtual ou exceda a memória do navegador.

### Verificação visual

`measureVisualQuality` compara conteúdo enquadrado em 128 e 256 px, normaliza FPS e ignora bordas do candidato. Usa SSIM do plano Y, média de U/V e retenção de saturação. Os pisos atuais são estrutura `0,80`, cor `0,85` e saturação `0,70`; referência quase sem cor não é penalizada por saturação. Se o core WASM não tiver `ssim`, `signalstats` ou leitura de WebP animado, a medição equivalente precisa ser demonstrada, não simplesmente removida.

### Importação sem recompressão

O parser valida RIFF e quadros; a importação final também decodifica o WebP para rejeitar imagens corrompidas. A validação não modifica o arquivo. O ajuste de duração copia os blocos ANMF e muda apenas sequência e tempos. Um loop inseguro com primeiro quadro dependente do canvas é recusado. Quadros menores que 8 ms são recusados; um fragmento final de 1–7 ms pode emprestar até 7 ms do quadro anterior, com aviso e duração total inalterada.

EXIF, ICCP, XMP e chunks desconhecidos devem sobreviver. Trocar metadados é opcional. Repetir a animação pode aumentar o arquivo, portanto o orçamento é conferido depois do ajuste. A duração audível do Opus é obtida pelos granule positions menos o pre-skip; a duração do contêiner reportada por um probe não é um substituto exato.

## Dependências exclusivas do Node

| Ponto | Dependência atual | Tratamento no caminho web |
| --- | --- | --- |
| `ffmpeg.ts` | `child_process.execFile`, `fs`, `os.tmpdir`, executáveis FFmpeg/ffprobe e variáveis de ambiente | Adaptador FFmpeg.wasm no Worker, filesystem virtual e análise de mídia compatível |
| `convert.ts`, `frame-priority.ts`, encoder de `advanced.ts` | Caminhos, `readFile`/`writeFile`, execução nativa | Política de conversão separada do executor e do armazenamento temporário |
| `webp.ts`, `webp-timeline.ts` | `Buffer`, UUID de `node:crypto` | Leitor/escritor de bytes explícito e `crypto.randomUUID`; testes de equivalência binária |
| `import-pair.ts` | Caminhos, `stat`, leitura de arquivos e subprocesso de probe/validação | `Blob`/bytes, parser Ogg e validação de frames no Worker |
| `sound-sticker.ts` | Criptografia Node, helpers Baileys, filesystem de `SoundMemory` | Separar wire format, criptografia WebCrypto, upload e armazenamento; não importar o arquivo inteiro na UI |
| `whatsapp.ts` | Socket Baileys Node, `useMultiFileAuthState`, `pino`, filesystem de sessão/configuração | Adaptador browser comprovado e persistência IndexedDB da biblioteca |
| `library.ts` | Diretórios, `stat`, `readdir`, `unlink` e miniatura por processo externo | Repositório local com transações e Blobs; miniatura local |
| `media.ts`, `pair-media.ts` | `IncomingMessage`, streams HTTP e diretórios temporários | Entrada por `File` e jobs locais; não existe upload ao projeto |
| `server.ts`, `util.ts`, `env.ts`, `start.ts` | Servidor HTTP, headers, `process.env`, `.env`, abrir pasta/navegador | Fora do bundle web; defaults versionados e serviços locais do navegador |
| `wa-version.ts` | Fetch helper da implementação Node | Mecanismo da biblioteca browser ou consulta direta autorizada por CORS; fallback versionado com erro 405 tratado |

Não há necessidade de polyfills genéricos de filesystem, sockets Node ou `process`. Um filesystem virtual privado do FFmpeg dentro do Worker é processamento no navegador; um serviço local acessado por HTTP seria uma bridge e não satisfaz o objetivo.

### Separação preparatória já feita

- `src/errors.ts` concentra `ConversionError` e `ToolError`; `ffmpeg.ts` os reexporta, preservando a identidade dos construtores e `instanceof` dos consumidores atuais.
- `src/advanced-options.ts` contém os tipos, a validação e os filtros puros. `advanced.ts` mantém o encoder nativo e os reexports de compatibilidade.
- `webp-timeline.ts` e `estudio/lib/metadata.ts` importam erros do módulo neutro.
- Essa extração não altera os comandos do encoder nem os algoritmos. Também **não torna toda a conversão portável**: o parser WebP ainda usa `Buffer`, `webp.ts` ainda importa `node:crypto` e a orquestração ainda usa I/O nativo.

## Envio especial: requisito de equivalência

O núcleo atual prepara e sobe WebP e OGG separadamente e monta:

```text
Message
└─ 134 FutureProofMessage
   └─ 1 Message
      └─ 26 StickerMessage
         └─ 26 AudioMessage
```

O áudio recebe `streamingSidecar`: HMAC-SHA256 truncado em 10 bytes por bloco de 64 KiB do áudio cifrado, encadeado com o IV ou os 16 bytes anteriores. A cifragem é AES-256-CBC; o hash do arquivo cifrado com MAC é comparado ao `fileEncSha256` do upload antes de aceitar o sidecar.

Os helpers binários podem usar `Uint8Array`/`DataView`; AES-CBC, HMAC, SHA-256 e derivação podem usar WebCrypto com vetores de teste. Isso não resolve automaticamente transporte, upload ou serialização da biblioteca WASM. Se o adaptador decodificar e reencodar apenas campos conhecidos, pode perder 134 ou o áudio 26. A prova de conceito deve testar os bytes enviados, a cópia `deviceSentMessage` e a reprodução no destinatário. Um ID retornado por `sendMessage` sozinho não é prova suficiente.

`SoundMemory` é um apoio legado de recebimento/respostas do bot, não é instanciado pelo estúdio atual. Se for reutilizado, seus descritores de mídia e chaves também são dados sensíveis e precisam sair do filesystem para armazenamento local específico.

## Segurança e bloqueios que a prova de conceito precisa resolver

- **WebSocket:** testar a conexão direta real da página publicada. A API browser fornece seu próprio `Origin`; aceitar ou rejeitar esse Origin é decisão do servidor. Isso é distinto do CORS de um `fetch` HTTP.
- **Mídia:** testar upload HTTPS criptografado e leitura da resposta a partir do Pages. `no-cors`, uma resposta opaca ou um Service Worker não comprovam que o resultado exigido pelo protocolo ficou acessível. Não usar proxy ou desabilitar verificações.
- **Persistência:** credenciais e ratchets precisam de escrita consistente durante as operações, não só ao fechar a aba. Duas abas não devem escrever simultaneamente na mesma sessão sem coordenação.
- **Origem:** IndexedDB/OPFS são associados à origem. `/figurinhas-pilas/` não é uma fronteira de segurança contra outro aplicativo em `https://josepilas.github.io`. Nomes de base diferentes evitam colisão, mas não impedem um script malicioso da mesma origem.
- **XSS e dependências:** nomes de arquivos, metadados, grupos, mensagens de erro e logs são dados não confiáveis. Manter escape/`textContent`, versões fixadas e assets controlados; nunca registrar QR, tokens, chaves, estados de autenticação ou frames brutos do protocolo.
- **Armazenamento:** quota e remoção de dados pelo navegador devem produzir erros compreensíveis e permitir recuperação. Criptografar com uma chave disponível ao mesmo JavaScript não protege a sessão de XSS nessa origem.

As APIs e o modelo de armazenamento estão descritos nas especificações de [IndexedDB](https://w3c.github.io/IndexedDB/), [File System](https://fs.spec.whatwg.org/) e [WebCrypto](https://w3c.github.io/webcrypto/). A implementação de integração deve registrar separadamente o que foi comprovado em `baileyrs` e no cliente de referência, com commit/versão e evidências da execução browser.

## Créditos e conclusão desta etapa

A preparação neutra foi verificada com `npm run typecheck` e 18 testes direcionados de opções avançadas, metadados e linha do tempo WebP. Uma verificação adicional confirmou identidade de classes/`instanceof`, reexports para as mesmas funções e equivalência do código transpilado dos filtros/normalizador. O corpo do encoder nativo permaneceu inalterado.

O bundle `platform=browser` dos novos pontos neutros foi produzido sem polyfills, contendo somente `src/errors.ts`, `src/advanced-options.ts` e `estudio/lib/metadata.ts` como entradas runtime. Isso comprova a separação desses módulos; não comprova os codecs WASM nem a integração WhatsApp. A suíte nativa completa não foi executada nesta auditoria.

Conservar `LICENSE` (MPL 2.0), `NOTICE` e `LICENSES/upstream-MIT.txt`, os avisos por arquivo e a autoria de JOSÉ PILAS. O manifesto e os links de publicação devem usar o repositório renomeado `josepilas/figurinhas-pilas`.

A auditoria está concluída como levantamento do código. Autenticação, grupos, mídia sonora, sessão após reload e publicação funcional continuam sendo **critérios de aceitação pendentes de execução**, e não podem ser declarados concluídos por esta análise.
