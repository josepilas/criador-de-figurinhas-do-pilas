# Componentes da validação web

O **Figurinhas do Pilas** é de **JOSÉ PILAS**. Seu código próprio continua sob MPL 2.0; os créditos anteriores estão em `NOTICE` e `LICENSES/upstream-MIT.txt`.

As provas de conceito distribuem componentes externos sem modificar seus binários:

| Componente | Versão | Licença declarada | Código-fonte e construção |
| --- | --- | --- | --- |
| `@oxidezap/baileyrs` | 0.4.1 | MIT | https://github.com/oxidezap/baileyrs |
| `@oxidezap/whatsapp-rust-bridge` | 0.28.0 | MIT | https://github.com/oxidezap/whatsapp-rust-bridge |
| `qrcode` | 1.5.4 | MIT | https://github.com/soldair/node-qrcode |
| `@ffmpeg/ffmpeg` | 0.12.15 | MIT | https://github.com/ffmpegwasm/ffmpeg.wasm |
| `@ffmpeg/core` single-thread | 0.12.10 | GPL-2.0-or-later | https://github.com/ffmpegwasm/ffmpeg.wasm/tree/v0.12.10 |
| FFmpeg do core | 5.1.4 | Licenças do FFmpeg e bibliotecas compiladas | https://github.com/FFmpeg/FFmpeg/tree/n5.1.4 |

O core inclui bibliotecas como x264, libwebp e libopus. As fontes, versões, configurações e scripts de construção são publicados no [Dockerfile do core](https://github.com/ffmpegwasm/ffmpeg.wasm/blob/v0.12.10/Dockerfile), nos [scripts de build](https://github.com/ffmpegwasm/ffmpeg.wasm/tree/v0.12.10/build) e nos repositórios referenciados por esses scripts. Os arquivos instalados e seus hashes de integridade são fixados nos `package-lock.json` de cada prova de conceito.

O build do site acompanha os textos de licença em `licenses/`, incluindo MPL 2.0, o crédito MIT de origem, o texto GPL do FFmpeg e os avisos MIT dos componentes utilizados. Dependências de build não são executadas no computador do visitante.
