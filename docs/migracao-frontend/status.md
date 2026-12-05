# Estado verificável da migração frontend

Atualizado em **5 de dezembro de 2026**. Aplicativo de **JOSÉ PILAS**, com autoria e licenças preservadas.

**A migração completa ainda não foi concluída.** O código publicado neste estágio é a auditoria, a preparação de módulos neutros e duas provas de conceito independentes do editor. Autenticação, grupos e envio real com uma conta de teste são o gate exigido antes da integração completa.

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
| Autenticação de conta de teste | **Pendente do escaneamento humano do QR** |
| Recuperação da sessão autenticada após reload | Pendente de conta de teste |
| Grupos e conversas reais | Pendente de conta de teste |
| Envio de texto | Pendente de conta de teste e destino escolhido |
| Upload WebP/OGG e CORS autenticado do CDN | **Não testado com conta real ainda** |
| Figurinha sonora recebida e reproduzida | **Não testada ainda**; não foi substituída por compartilhamento/exportação |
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

O teste da URL HTTPS de WhatsApp confirmou WASM e QR real, sem requisições a localhost. O teste HTTPS de mídia confirmou WASM servido com `application/wasm`, ausência de COOP/COEP, ausência de SharedArrayBuffer e somente GETs para a própria origem. As credenciais do aplicativo desktop não foram copiadas para o navegador.

## Próximo passo necessário

Conectar uma conta de teste por QR e escolher o destino dos envios reais. Depois devem ser medidos: reload da sessão, grupos/chats, texto, upload de cada mídia, envelope sonoro e reprodução no destinatário. Falhas de CORS ou protocolo devem ser registradas e investigadas sem proxy, backend, alteração de Origin, `no-cors` ou relaxamento de TLS.

A sessão fica no navegador. IndexedDB é isolado por **origem**, não por caminho: outros projetos em `josepilas.github.io` compartilham essa origem. Não publicar QR, credenciais, chaves ou identificadores privados nos registros de evidência.
