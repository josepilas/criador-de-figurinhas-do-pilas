# Auditoria de mídia no navegador

Esta é uma prova independente, em `web/poc-media/`. Não substitui o editor existente e não declara a migração concluída. A autenticação, os grupos e o envio real do WhatsApp continuam sendo um requisito separado.

## Compilação examinada

- `@ffmpeg/ffmpeg` **0.12.15**, `@ffmpeg/core` **0.12.10**, versões fixadas no lockfile.
- Core oficial **single-thread**, identificado em execução como **FFmpeg 5.1.4**.
- Core JavaScript e WASM são copiados do pacote npm para o artefato pelo script `prepare-assets.mjs`. Não há download de CDN em tempo de uso.
- `public/vendor/`, `node_modules/` e `dist/` estão ignorados. O WASM de aproximadamente 32 MB não é adicionado manualmente ao Git; o build o inclui no artefato estático.
- Vite usa caminhos relativos e inclui os Workers no build. A página funciona sob um subdiretório, sem COOP/COEP, SharedArrayBuffer ou service worker que tente adicionar esses cabeçalhos.

O [Dockerfile oficial](https://github.com/ffmpegwasm/ffmpeg.wasm/blob/main/Dockerfile) fixa FFmpeg 5.1.4 e inclui libwebp, Opus e x264. Isso orientou a escolha; as afirmações de funcionamento abaixo vêm de execução real, não apenas dessa lista.

## Prova executada

Executada no Edge/Chromium 158, em uma página estática de produção, com `crossOriginIsolated=false` e `typeof SharedArrayBuffer === 'undefined'`. O teste cria uma fonte sintética dentro do WASM: não utiliza vídeos ou dados pessoais.

| Operação real | Resultado observado |
| --- | --- |
| Criar MP4 H.264/AAC e decodificá-lo novamente | Funcionou; fonte de 33.505 bytes |
| Inspecionar o MP4 por ffprobe | Saída JSON validada; o retorno do wrapper precisa de tratamento específico, descrito abaixo |
| Converter para WebP animado 512×512 com `libwebp_anim` | Funcionou; 6 quadros, 999 ms, 57.630 bytes |
| Preparar OGG/Opus mono a 48 kHz | Funcionou; 9.779 bytes; cabeçalhos OggS/OpusHead e canal mono conferidos |
| WebP animado lossless | Funcionou; 6 quadros, 414.708 bytes |
| Ler o WebP animado no FFmpeg 5.1.4 | **Não funciona**: não existe demuxer `webp_anim`; `webp_pipe` ignora ANIM/ANMF e termina com erro |
| Ler todos os quadros com ImageDecoder no Worker | Funcionou; 6 quadros e tempos idênticos aos blocos ANMF |
| Alternativa sem ImageDecoder: reconstruir WebP estático por ANMF e compor em OffscreenCanvas | Funcionou no fixture; 0 componentes RGBA diferentes da leitura ImageDecoder |
| Medir estrutura e cor usando os quadros decodificados no navegador | SSIM Y **0,998237**; média U/V **0,98404**; `signalstats` e SATAVG executados |
| Conferir pixels lossless contra referência RGB | **6.291.456 bytes** RGBA comparados, **0 diferenças** |
| Limpar temporários ao concluir | Nenhum arquivo temporário da prova permaneceu no filesystem do core |

As durações do fixture são `[166,167,167,166,167,166]` ms. A prova compara esses tempos do contêiner com os tempos lidos pelo decoder. Não presume que seis quadros de uma fonte nominal de um segundo somem exatamente 1.000 ms.

A execução de referência com essas verificações levou cerca de sete segundos nessa máquina, com mais de cem incrementos de um timer na página durante o processamento. Isso comprova que a thread principal continuou disponível; não é um benchmark de vídeos longos nem promessa de velocidade para o editor inteiro.

O relatório reproduzível fica em `web/poc-media/evidence/edge-single-thread.json`. A página permite baixar o relatório da própria execução. Ela também oferece a opção de forçar a alternativa Canvas para verificar que SSIM e lossless não dependem obrigatoriamente de ImageDecoder.

Há outra diferença importante entre API e execução: `ffprobe()` existe e escreve o JSON correto, mas o glue desta compilação retorna `-1` mesmo nessa execução bem-sucedida. A prova exige um arquivo novo com JSON válido e os campos esperados, e registra o código retornado. O adaptador não deve simplesmente transplantar a regra de exit code do `execFile` nativo nem ignorar erros de saída. Esse comportamento está vinculado às versões fixadas e deve ser reavaliado em uma atualização.

## Como preservar os algoritmos atuais

| Código atual | Adaptação no navegador |
| --- | --- |
| `src/ffmpeg.ts`: execFile, ffprobe, pastas temporárias | Adaptador assíncrono do core WASM, nomes exclusivos no filesystem do core, log/progresso por mensagens de Worker, limpeza em finally e terminate para cancelamento |
| `src/advanced.ts`: resolução, crop, FPS, qualidade, esforço, áudio | Os filtros e flags importantes foram exercitados no core; separar construção pura dos argumentos da leitura/gravação dos arquivos |
| `src/frame-priority.ts`: amostras, estimativa, busca, refinamento e confirmação real | Manter as fases e as regras; executar candidatos em uma fila do core ST. O paralelismo nativo de dois processos não deve se transformar em chamadas concorrentes inseguras ou em multithreading obrigatório |
| `src/visual-quality.ts`: SSIM, cor e saturação | Decodificar o candidato animado no navegador e fornecer quadros RGBA ao core, preservando os filtros e o parser de métricas. O teste comprovou SSIM e signalstats com esse caminho |
| `src/webp.ts` e `src/webp-timeline.ts`: contêiner, metadados, corte e repetição sem perdas | Portar operações Buffer para Uint8Array/DataView e randomUUID para crypto.randomUUID. Não é necessário recodificar a imagem |
| `src/import-pair.ts`: integridade, duração Ogg/Opus, corte/silêncio | Manter leitura de granules/pre-skip e manipulação de ANMF; validar bitstreams pelo decoder estático/nativo do navegador; usar Opus do WASM somente quando duração/formato exigir adaptação |
| Biblioteca em `saida/` | IndexedDB para Blob e metadados; OPFS opcional para arquivos grandes. Esse armazenamento persistente ainda não foi integrado ao editor pela prova de codecs |

`src/webp.ts` atualmente importa `node:crypto`, e `src/webp-timeline.ts` depende do módulo de erros do executor Node. Esses acoplamentos precisam ser removidos na extração de módulos puros; adicionar um polyfill de Node ao bundle não é a adaptação proposta.

## Decoder alternativo

`src/webp-frames.ts` na prova cria um contêiner estático para cada payload ANMF, sem mudar VP8/VP8L/ALPH, decodifica com `createImageBitmap`, aplica blend/dispose em OffscreenCanvas e emite um quadro por vez com os tempos originais. Esse caminho evita depender do demuxer ausente ou de uma instalação externa de FFmpeg.

A comparação exata já passou para o WebP gerado pelo core, incluindo quadros parciais produzidos por seu encoder. Antes de integrar ao editor, a matriz de regressão ainda precisa cobrir ICC, transparência parcial, todos os métodos de descarte e navegadores fora do Edge. A prova não transforma essa amostra em uma garantia universal.

ImageDecoder é uma otimização disponível no navegador testado, não uma dependência obrigatória da arquitetura. A alternativa Canvas é mantida separada para ser usada quando ele faltar.

## Memória e limites ainda relevantes

- O filesystem temporário do core é memória WASM. IndexedDB/OPFS persistem arquivos fora dele, mas não removem o custo de decodificação ou de cópias para o core.
- O limite de entrada de 2 GB documentado pelo projeto é um teto do runtime; aparelhos podem ficar sem memória muito antes disso. A interface precisa estimar orçamento e informar essa situação sem travar.
- O gerador de quadros permite descartar amostras imediatamente. Não acumular um vídeo de 30 s × 60 fps em RGBA: isso sozinho pode consumir quase 2 GB.
- A prova transfere os buffers para o Worker/core e fecha ImageBitmap/VideoFrame. Na migração do editor, referências a Blob URLs e arquivos do core precisam ser liberadas também ao substituir um arquivo, falhar ou cancelar.
- A prova ainda não integra IndexedDB/OPFS, a biblioteca completa, todos os formatos de entrada ou os algoritmos inteiros de compressão. Essas etapas ficam condicionadas à prova funcional do WhatsApp solicitada pelo usuário.

## Reprodução para desenvolvimento

Dentro de `web/poc-media/`, `npm ci` e `npm run build` geram somente arquivos estáticos em `dist/`. `npm run preview` serve esses arquivos para os testes de desenvolvimento; esse servidor não faz parte do produto nem é necessário para quem acessa GitHub Pages.

O teste de caminho aninhado usa o mesmo build sob `/figurinhas-pilas/media/`. A publicação definitiva deve repetir a prova no endereço HTTPS do GitHub Pages.

## Verificação da publicação HTTPS

Em **5 de dezembro de 2026**, a prova foi executada no endereço público
<https://josepilas.github.io/figurinhas-pilas/poc-media/>, pelo Edge/Chromium 158.
A execução publicada levou **12,68 s**, incluindo o carregamento do core, e
reproduziu os resultados de WebP animado, OGG/Opus, lossless, tempos dos quadros
e SSIM da tabela. Na comparação lossless, os **6.291.456 bytes RGBA** novamente
apresentaram **zero diferenças**. A alternativa Canvas também correspondeu ao
ImageDecoder sem diferenças de pixels.

O arquivo WASM respondeu **HTTP 200** com `application/wasm`. Foram observados
somente sete pedidos **GET**, todos para os arquivos estáticos em
`josepilas.github.io`; nenhum pedido para localhost, backend ou serviço de
conversão. `crossOriginIsolated` permaneceu `false`, SharedArrayBuffer não estava
disponível e não havia cabeçalhos COOP/COEP. Nenhum erro de JavaScript foi
registrado na página.

A limitação do demuxer `webp_anim` continuou sendo exibida como não suportada no
core, com as alternativas de leitura do navegador aprovadas. Isso confirma a
prova de processamento publicada, sem antecipar a conclusão da migração do
editor ou da integração com o WhatsApp.

## Referências primárias

- [Instalação oficial e Worker](https://ffmpegwasm.netlify.app/docs/getting-started/installation/)
- [Uso oficial, ESM e core single-thread](https://ffmpegwasm.netlify.app/docs/getting-started/usage/)
- [Build do core e versões das bibliotecas](https://github.com/ffmpegwasm/ffmpeg.wasm/blob/main/Dockerfile)
- [Configuração single-thread sem pthreads](https://github.com/ffmpegwasm/ffmpeg.wasm/blob/main/build/ffmpeg.sh)
- [FAQ: desempenho, memória e licenças](https://ffmpegwasm.netlify.app/docs/faq/)
- [Especificação RIFF/ANIM/ANMF e composição](https://developers.google.com/speed/webp/docs/riff_container)

Autoria do aplicativo preservada: **José Pilas**. O core e suas dependências possuem licenças próprias, além da MPL 2.0 do aplicativo.
