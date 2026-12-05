# Amostra pública de figurinha sonora

Arquivos sintéticos feitos para o teste do Figurinhas do Pilas, de **José Pilas**.
Não contêm dados de uma conta WhatsApp, conversas, fotos ou gravações pessoais.
Distribuídos sob **MPL 2.0**.

- `pilas-teste.webp`: animação de formas coloridas e rótulos PILAS / TESTE DE SOM,
  tela **512×512**, **36 quadros**, duração codificada de **3.000 ms**, **325.280 bytes**.
- `pilas-teste.ogg`: tom sintético de 660 Hz com início e fim suaves, **OGG/Opus
  mono**, **48 kHz**, **3.000 ms audíveis**, **23.152 bytes**. A leitura de duração
  pelo ffprobe inclui 6,5 ms de pre-skip; os granules Opus conferem os três segundos.

A imagem foi gerada a partir do filtro sintético `testsrc2`, com rótulos
rasterizados usando uma fonte do sistema do mantenedor. Nenhum arquivo de fonte
é incluído. Apenas o tempo do último quadro foi ajustado para a soma dos
tempos atingir três segundos exatos; os bitstreams das imagens não foram alterados.
O áudio usa seno de amplitude moderada e fades, sem conteúdo de terceiros.

SHA256:

```text
4bf49851cf865deea8b76de578095866308922fdaf4a6d4ecdbcbffb1ea34b0a  pilas-teste.webp
4ed75963931451e3bff64290b45b0f00602410a5226ae6b7dc7e5e470ea4ee01  pilas-teste.ogg
```

Carregar a amostra não envia mensagens. O botão de envio da prova de conceito é
uma ação separada e deve usar uma conta e um destino de teste.
