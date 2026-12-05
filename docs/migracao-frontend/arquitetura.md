# Arquitetura frontend: proposta condicionada à prova de conceito

Esta separação é o destino técnico da migração do **Figurinhas do Pilas**, de JOSÉ PILAS. Não é uma declaração de que o WhatsApp já funciona integralmente no Pages. O teste independente de autenticação, grupos e envio sonoro precisa comprovar essa parte antes de acoplar o editor.

## Responsabilidades e limites

```mermaid
flowchart LR
  UI[Interface e editor] --> APP[Serviços da aplicação]
  APP --> MEDIA[Worker de mídia\nFFmpeg.wasm single-thread]
  APP --> WA[Adaptador WhatsApp\nPOC obrigatória]
  APP --> LIB[Biblioteca local]
  MEDIA --> TEMP[Temporários locais]
  LIB --> DB[IndexedDB / OPFS opcional]
  WA --> AUTH[Sessão local transacional]
  WA --> DIRECT[Conexão TLS direta com WhatsApp]
  MEDIA --> LOG[Eventos de progresso e log]
  WA --> LOG
  LOG --> UI
```

| Componente | Responsabilidade | Não deve fazer |
| --- | --- | --- |
| Interface/editor | Estado visual, arquivos escolhidos, trecho, recorte, avançado, prévia, seleção e log | Rodar FFmpeg na thread principal ou manipular chaves da sessão |
| Serviços de aplicação | Coordenar jobs, validação de opções, gravação do resultado e envio escolhido | Buscar `/api/*` em localhost ou trocar envio por compartilhamento externo |
| Domínio de mídia | Busca de compressão, critérios visuais, regras do par e metadados | Conhecer caminhos reais, `child_process` ou transporte WhatsApp |
| Executor de mídia | Carregar core WASM fixado, executar filtros/codecs e administrar arquivos virtuais | Depender de SharedArrayBuffer/headers especiais ou de executáveis instalados |
| Biblioteca | Gravar, consultar, excluir e ordenar Blobs e metadados de forma consistente | Guardar credenciais junto de itens exportáveis da biblioteca |
| Adaptador WhatsApp | Estado de conexão, sessão, grupos/chats, upload direto e envio do envelope sonoro | Enviar credenciais a uma API controlada pelo projeto ou ocultar um proxy |
| Persistência de sessão | Ler e atualizar credenciais/chaves conforme o contrato real da biblioteca | Reutilizar por suposição o JSON do adaptador Node ou exportar chaves em logs |
| Log | Eventos estruturados sanitizados, buffer de 1.000 entradas, copiar/limpar | Capturar indiscriminadamente console, QR e frames de protocolo |

Os contratos devem permitir testar cada componente com adaptadores simulados. Na produção web, somente os adaptadores browser devem ser construídos. O adaptador Node pode continuar como referência de testes e histórico da versão local, sem ser importado pelo bundle web.

## Contratos mínimos

As assinaturas abaixo são uma proposta de fronteira, não uma API já integrada:

```ts
type OperationEvent = {
  jobId: string;
  stage: string;
  status: 'started' | 'progress' | 'completed' | 'failed';
  elapsedMs?: number;
  progress?: number; // apenas quando a etapa fornece uma medida real
  details?: Record<string, string | number | boolean>;
};

interface MediaService {
  inspect(file: File, signal?: AbortSignal): Promise<MediaInfo>;
  preview(file: File, signal?: AbortSignal): Promise<Blob>;
  convert(file: File, options: ConversionOptions, signal?: AbortSignal): Promise<StickerAsset>;
  importPair(webp: File, ogg: File, options: PairOptions, signal?: AbortSignal): Promise<StickerAsset>;
  subscribe(listener: (event: OperationEvent) => void): () => void;
}

interface LibraryRepository {
  list(): Promise<LibraryItem[]>;
  get(id: string): Promise<StickerAsset | undefined>;
  save(asset: StickerAsset): Promise<string>;
  remove(id: string): Promise<void>;
}

interface WhatsAppGateway {
  connect(): Promise<void>;
  disconnect(): Promise<void>; // conserva a sessão local
  logout(): Promise<void>; // tenta desvincular e apaga a sessão local
  clearLocalSession(): Promise<void>;
  listRecipients(force?: boolean): Promise<Recipient[]>;
  sendSoundSticker(recipient: Recipient, asset: StickerAsset): Promise<SendReceipt>;
  subscribe(listener: (event: ConnectionEvent) => void): () => void;
}
```

`StickerAsset` contém WebP e OGG como Blobs/bytes, duração, dimensões, número de quadros, metadados e informação de compressão/preservação. `SendReceipt` deve distinguir preparação, upload, confirmação do servidor e falha; não deve prometer que o destinatário reproduziu o som só porque houve um ID de mensagem.

Os modelos do domínio devem ser extraídos para módulos neutros. `src/errors.ts` e `src/advanced-options.ts` já iniciam essa separação. Imports `type` não devem criar dependências runtime do executor nativo.

## Worker de mídia e memória

1. A UI conserva um `File`/`Blob` de origem e envia um job identificado ao Worker. Não deve converter um vídeo inteiro em base64/JSON.
2. A análise verifica duração, rotação, áudio, dimensões e suporte da prévia. O original compatível pode ser usado diretamente no `<video>` por URL de objeto.
3. O domínio gera as mesmas amostras, filtros e candidatos do algoritmo nativo. O executor opera em uma fila single-thread e nomes temporários por job.
4. Cada estágio emite início, progresso quando disponível, duração e erro. Percentuais de uma tentativa não devem ser apresentados como percentual exato de toda a busca adaptativa.
5. O resultado só é persistido após conferir WebP, áudio, metadados e orçamento real. Limpar amostras, intermediários e saídas de tentativas descartadas em `finally`.
6. Cancelamento deve interromper a execução de fato. Se o executor exigir terminar/recriar o Worker, a UI informa o cancelamento e o próximo job recarrega o core. `AbortController` na UI sozinho não cancela um FFmpeg já executando.
7. Ao trocar prévia, remover item ou fechar modal, revogar URLs de objeto. Ao transferir `ArrayBuffer`, considerar que o emissor perde acesso ao buffer transferido; manter o original necessário para novas tentativas.

Uma instância single-thread não precisa de COOP/COEP. Isso deve ser comprovado na página publicada com `crossOriginIsolated === false`, não ocultado por um dev server que injete esses headers. Se um recurso faltar no core, compilar e distribuir um core single-thread adequado é uma alternativa a investigar; remover análise de qualidade ou animação não é equivalente.

### Checklist do core, com execução real

| Capacidade | Exercício obrigatório |
| --- | --- |
| Entrada e prévia | MP4 H.264/AAC, formato que exija transcodificação e vídeo rotacionado |
| WebP | `libwebp_anim`, lossy e lossless, transparência, 512×512 e animação com mais de um quadro |
| Leitura animada | Decodificar todos os quadros, não apenas extrair a primeira imagem do contêiner |
| Áudio | Extrair e produzir OGG/Opus 48 kHz, corte, pad, canais, volume e timestamps |
| Filtros da busca | `fps`, `scale`, `crop`, `pad`, `setsar`, `format`, `setpts`, `concat` e preparação das amostras |
| Qualidade | `ssim`, `signalstats`/SATAVG e normalização a 128/256, ou equivalência testada de um substituto |
| Validação | Arquivo corrompido no último quadro deve falhar; bytes de WebP válido preservado devem permanecer idênticos |

Uma lista de `-encoders`/`-muxers` é diagnóstico inicial, não prova de que cada caminho de execução funciona.

## Persistência local

Proposta de bases separadas e versionadas: biblioteca (`items`, `media`, `thumbs`, `settings`) e sessão WhatsApp (stores e transações exigidos pela biblioteca). A separação facilita limpar apenas a sessão; não cria isolamento contra scripts da mesma origem.

- Salvar WebP, OGG e metadados em uma transação quando estiverem em IndexedDB. Uma falha parcial não pode deixar um item que parece enviável sem áudio.
- Usar Blob em IndexedDB como caminho básico. OPFS pode guardar temporários/originais grandes quando disponível; tratar sua ausência com outro armazenamento browser, sem exigir instalação.
- Consultar `navigator.storage.estimate()` e tratar `QuotaExceededError`. Solicitar armazenamento persistente quando adequado, sem prometer que a solicitação sempre será concedida.
- Manter manifesto de temporários por job e remover sobras após falha/reabertura. Não apagar a biblioteca nem a sessão ao limpar cache de mídia.
- Gravar credenciais durante os eventos de atualização, com tipos binários preservados e escrita consistente. Evitar o modelo de um JSON completo salvo apenas no fim.
- Coordenar abas para existir um único proprietário da sessão. Uma segunda aba deve indicar a conexão ativa ou assumir somente após liberação segura; um simples teste de “flag no localStorage” sem coordenação não garante exclusão.

O usuário precisa saber que limpar os dados do site, usar modo privado ou ocorrer remoção de dados pelo navegador pode eliminar a sessão/biblioteca. Nomes de banco não são segredo. A API de armazenamento é documentada em [IndexedDB](https://w3c.github.io/IndexedDB/) e [File System](https://fs.spec.whatwg.org/).

## Integração WhatsApp e gate obrigatório

O adaptador só pode ser integrado ao editor depois destes testes numa página estática independente:

| Gate | Evidência exigida |
| --- | --- |
| Inicialização | JS e WASM carregados no navegador, versão/commit registrado, nenhum import Node no caminho runtime |
| Transporte | WebSocket TLS direto chega ao estágio de autenticação a partir da origem do Pages |
| Autenticação | Usuário escaneia QR de uma conta de teste e a biblioteca confirma conexão real |
| Sessão | Reload reconecta sem QR; desconectar conserva; limpar apaga e impede reconexão automática atrasada |
| Destinos | Consulta real retorna grupos; requisitos de chats individuais são avaliados separadamente |
| Texto | Mensagem de teste chega ao destino de teste escolhido e autorizado |
| Upload | WebP e OGG criptografados sobem diretamente e os descritores necessários são lidos no navegador |
| Figurinha sonora | Destinatário recebe e reproduz animação e áudio, com envelope e sidecar equivalentes aos atuais |
| Falhas | Offline, timeout, sessão substituída, expiração e restrição de Origin/CORS recebem erro real e compreensível |

Não usar credenciais da instalação local para abreviar esse teste. Não considerar mocks de conexão, chamadas por Node, uma API de upload intermediária ou um build concluído como substitutos da execução browser.

A fronteira de envio precisa permitir montar ou preservar `134 → 1 → 26 → 26` e os descritores de mídia. Se o codec/protobuf do Rust descartar campos desconhecidos, adaptar o schema/encoder em WASM ou uma API de bytes explícita, com testes. Patch de `proto.Message.encode` feito para Baileys em JavaScript não deve ser presumido aplicável ao core Rust.

WebCrypto pode realizar AES-CBC/HMAC/SHA-256 e a derivação apropriada, mas é preciso comparar sidecar e hashes aos vetores atuais. Esse port não concede acesso a endpoints que recusem a origem. A documentação da API está em [WebCrypto](https://w3c.github.io/webcrypto/).

Se a falha observada for de Origin/CORS, registrar host, estágio, comportamento do navegador e resposta disponível, sem tokens. Investigar endpoints e formatos de requisição legitimamente suportados. Não trocar silenciosamente por exportação/compartilhamento, não desabilitar validação TLS/CORS e não introduzir proxy, bridge ou backend. Enquanto o envio sonoro direto não passar, a arquitetura completa permanece **não validada**.

## Segurança da sessão e do build

- Autenticação fica somente no armazenamento do navegador e na negociação direta com o WhatsApp. A hospedagem estática do projeto não recebe uma API de credenciais.
- Tratar XSS como acesso à sessão. Usar texto/escape nos dados não confiáveis e manter a sanitização do log; não prometer que uma chave criptográfica acessível ao mesmo script protege contra esse script.
- Outros projetos sob `https://josepilas.github.io/` compartilham a origem. Um domínio dedicado pode isolar a aplicação dos demais projetos; o subdiretório do repositório não faz isso.
- Fixar versões e distribuir JS, Workers e WASM necessários no artefato estático. Verificar licenças de cada core/dependência e conservar os créditos MPL 2.0/MIT existentes.
- Atualizações de Service Worker/cache, se forem introduzidas, precisam ser versionadas e não podem substituir arquivos durante um job ativo ou manter um worker antigo com um schema de sessão incompatível.

## Publicação e verificação

O build deve gerar somente arquivos estáticos, com base `/figurinhas-pilas/` e carregamento relativo dos Workers/WASM. Arquivos de entrada, resultados, sessões, `.env`, configurações privadas, `node_modules` e instaladores não integram o artefato web. GitHub Actions pode usar Node e ferramentas de compilação no CI; o usuário não executa nenhuma delas.

Na URL HTTPS publicada, conferir requisições reais de cada `.wasm`/Worker e execução, não só status 200: uma resposta HTML de fallback também pode ter status 200. A rede deve conter somente assets estáticos e comunicação direta requerida com o WhatsApp; nenhuma dependência de localhost, companion, função serverless ou API do projeto.

O encerramento da migração exige a lista completa do pedido: importar/editar vídeo, gerar WebP + OGG, conectar, listar destinos, enviar figurinha sonora, recuperar sessão após reload, desconectar e limpar sessão. Até esses gates passarem, a publicação de uma POC é uma **POC**, não a migração entregue.
