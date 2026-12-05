# Estado verificável da migração frontend

Atualizado em **5 de dezembro de 2026**. Aplicativo de **JOSÉ PILAS**, com autoria e licenças preservadas.

**A migração completa ainda não foi concluída.** O código publicado neste estágio é a auditoria, a preparação de módulos neutros e duas provas de conceito independentes do editor. O usuário confirmou conexão no Brave e recebimento de uma mensagem de texto em **Você mesmo**. Essa é evidência humana de autenticação e envio de texto, não uma observação da automação. O gate completo de WhatsApp ainda depende de sessão após reload, destinos corretamente separados, mídia sonora e limpeza da sessão.

| Etapa ou operação | Evidência atual |
| --- | --- |
| Auditoria e mapa de funcionalidades | Concluídos em `auditoria.md` e `arquitetura.md` |
| Erros, opções, validação e filtros reutilizáveis | Módulos sem imports Node; reexports preservados; 66 testes nativos aprovados |
| Build/publicação estática | GitHub Actions construiu e publicou o artefato de 38,8 MiB com WASM e Workers locais |
| WASM WhatsApp no Pages | Inicializou em Worker real no Edge, com `crossOriginIsolated === false` |
| WebSocket direto | Abriu conexão com o WhatsApp e chegou ao QR real sem alterar Origin/TLS |
| Fonte de versão do cliente | Consulta legível por CORS à fonte oficial da Meta; corrigiu o código 405 do padrão antigo |
| QR na URL HTTPS publicada | Gerado em `https://josepilas.github.io/figurinhas-pilas/poc-whatsapp/` |
| Envelope 134/1/26/26 e sidecar | Dois testes sintéticos aprovados com o codec distribuído e WebCrypto; não equivalem a envio real |
| Autenticação real no navegador | **Confirmada pelo usuário no Brave**; não observada pela automação |
| Recuperação da sessão autenticada após reload | **Pendente de teste específico**; a conexão inicial não comprova persistência |
| Grupos e conversas reais | Usuário relatou destinos recebidos; seletor corrigido com categorias e filtros por JID, sete testes e teste de interface sintético aprovados; aguarda conferência da lista real |
| Envio de texto | **Usuário confirmou recebimento em Você mesmo no Brave**; ainda não comprova envio para um grupo |
| Upload WebP/OGG e CORS autenticado do CDN | **Ainda sem evidência de teste autenticado**; envio de texto não exercita upload de mídia |
| Figurinha sonora recebida e reproduzida | **Pendente de teste real**; não foi substituída por compartilhamento/exportação |
| Desconectar preservando a sessão | **Pendente de teste específico** |
| Apagar os dados locais da sessão | **Pendente de teste específico**; deve ser distinguido de revogar o aparelho no WhatsApp |
| WebP animado, lossless e OGG/Opus no Pages | Gerados em FFmpeg.wasm single-thread real; sem servidor local |
| Leitura de animação WebP | O core FFmpeg 5.1.4 não possui `webp_anim`; alternativas ImageDecoder e composição Canvas foram testadas |
| Comparação sem perdas | 6.291.456 componentes RGBA comparados sem diferenças, com tempos dos quadros preservados |
| SSIM/cor/saturação | Filtros executados com os quadros decodificados no navegador; Y 0,998237 e cor 0,98404 no teste sintético |
| `ffprobe` | Produziu JSON estruturalmente válido no teste, mas retorna `-1` nesta combinação de core/glue; adaptação deve validar o resultado |
| Editor completo e biblioteca IndexedDB | **Ainda não integrados**; aguardam o gate real de WhatsApp |

## Páginas publicadas

- [Entrada da validação](https://josepilas.github.io/figurinhas-pilas/)
- [POC WhatsApp](https://josepilas.github.io/figurinhas-pilas/poc-whatsapp/)
- [POC mídia](https://josepilas.github.io/figurinhas-pilas/poc-media/)

O teste automatizado anterior da URL HTTPS de WhatsApp confirmou WASM e QR real, sem requisições a localhost. O teste HTTPS de mídia confirmou WASM servido com `application/wasm`, ausência de COOP/COEP, ausência de SharedArrayBuffer e somente GETs para a própria origem. As credenciais do aplicativo desktop não foram copiadas para o navegador.

## Confirmação humana posterior no Brave

O usuário informou que conseguiu conectar e recebeu a mensagem de teste em **Você mesmo**. Também relatou que grupos e contatos foram exibidos misturados. Essas confirmações avançam os gates de autenticação e texto, mas não devem ser apresentadas como captura de rede, inspeção de sessão ou teste automatizado do Brave. Não houve confirmação equivalente de upload, figurinha sonora, reprodução no destinatário, reload ou desconectar/limpar.

## Próximo passo necessário

Conferir a separação entre grupos e contatos reais e a recuperação da sessão após reload. A página agora oferece uma amostra sintética pública de três segundos, WebP 512×512 e OGG/Opus mono, com prévia e carregamento sem envio automático. O indicador de sessão recuperada foi corrigido para não contar o reinício do pareamento inicial como reload. Ainda devem ser confirmados: seleção correta de um grupo, upload de cada mídia com os controles normais de CORS, envio do envelope sonoro, reprodução da animação e do áudio no destinatário, desconectar preservando a sessão e apagar seus dados locais. Os envios reais autorizados nesta prova usam **Você mesmo**. O recebimento de texto não substitui os testes de mídia. Falhas de CORS ou protocolo devem ser registradas e investigadas sem proxy, backend, alteração de Origin, `no-cors` ou relaxamento de TLS.

## Interface a preservar

O usuário reforçou que a aplicação final deve ter a mesma interface da versão de PC. A base é `estudio/public/index.html`, `style.css`, `app.js` e `favicon.svg`, preservando editor, seleção de trechos, recorte, controles avançados, biblioteca, prévias e log retrátil. A interface independente desta prova serve apenas à validação e não substitui o editor. A adaptação deverá trocar os contratos nativos de processamento, armazenamento e conexão por módulos do navegador e ajustar os caminhos de recursos para o GitHub Pages.

A sessão fica no navegador. IndexedDB é isolado por **origem**, não por caminho: outros projetos em `josepilas.github.io` compartilham essa origem. Não publicar QR, credenciais, chaves ou identificadores privados nos registros de evidência.
