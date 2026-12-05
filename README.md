<p align="center">
  <img src="docs/banner.svg" alt="Criador de Figurinhas do Pilas — seu vídeo, sua figurinha, seu nome" width="100%">
</p>

> **Migração web em validação:** o destino é uma aplicação 100% no navegador em
> [GitHub Pages](https://josepilas.github.io/figurinhas-pilas/). As provas de conceito
> de WhatsApp e mídia são independentes do editor e ainda precisam cumprir os testes
> reais de autenticação, grupos e envio sonoro. A migração completa não está declarada
> concluída. Veja a [auditoria](docs/migracao-frontend/auditoria.md) e a
> [arquitetura](docs/migracao-frontend/arquitetura.md).

<p align="center">
  <strong>Transforme seus vídeos em figurinhas animadas com som.</strong><br>
  Escolha o trecho, ajuste o recorte, coloque seu nome e envie para o destino certo.
</p>

<p align="center">
  <img alt="Node.js 22.12 ou superior" src="https://img.shields.io/badge/Node.js-%E2%89%A522.12-339933?logo=node.js&amp;logoColor=white">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&amp;logoColor=white">
  <img alt="FFmpeg local" src="https://img.shields.io/badge/FFmpeg-local-168B46?logo=ffmpeg&amp;logoColor=white">
  <a href="LICENSE"><img alt="Licença MPL 2.0" src="https://img.shields.io/badge/licen%C3%A7a-MPL_2.0-176B47"></a>
</p>

<p align="center">
  <a href="#começar-a-usar">Começar a usar</a> ·
  <a href="#crie-sua-primeira-figurinha">Criar uma figurinha</a> ·
  <a href="#como-funciona-a-compressão">Compressão</a> ·
  <a href="#desenvolvimento">Desenvolvimento</a>
</p>

---

## Feito por JOSÉ PILAS

O **Criador de Figurinhas do Pilas** é um aplicativo que roda no seu computador e
abre no navegador. Você escolhe um vídeo com áudio, prepara a figurinha do seu
jeito e usa sua conta do WhatsApp para enviá-la quando quiser.

| Você escolhe | O criador faz |
| --- | --- |
| **O momento certo** | Usa somente o trecho que você marcar, com até 30 segundos. |
| **O enquadramento** | Recorta em um quadrado ou mantém a imagem inteira com bordas transparentes. |
| **O nome e o autor** | Grava os textos na figurinha para aparecerem no WhatsApp. |
| **O destino** | Envia para **Você mesmo** ou para um grupo da sua conta. |
| **O vídeo** | Ajusta a compressão automaticamente para o resultado caber no limite. |
| **Os controles avançados** | Define qualidade, FPS, dimensões de trabalho, compressão e áudio. |
| **Um WebP + um OGG prontos** | Combina os arquivos preservando a imagem e ajustando a duração escolhida. |

As figurinhas ficam numa biblioteca local para ver, ouvir e enviar novamente.
A criação funciona mesmo com o WhatsApp desconectado.

## Começar a usar

### Baixar a versão do seu sistema

Na seção [Releases](https://github.com/josepilas/figurinhas-pilas/releases),
baixe o ZIP de **Windows**, **macOS** ou **Linux** e extraia a pasta inteira antes
de abrir o inicializador indicado abaixo. Os ZIPs incluem o aplicativo e seu
inicializador; as ferramentas e dependências são preparadas na primeira abertura.
O arquivo `SHA256SUMS.txt` permite conferir a integridade dos downloads.

### Requisitos

- **Node.js 22.12 ou mais novo** — [baixar a versão LTS](https://nodejs.org).
- **FFmpeg e ffprobe**, com suporte a WebP, Opus e H.264.
- Um navegador atual e espaço livre para os arquivos temporários.

Os inicializadores abaixo verificam as ferramentas e instalam o que faltar.
É preciso internet na preparação inicial; o sistema pode pedir senha de administrador.

### Windows: abra pelo atalho

1. Baixe ou copie este projeto para uma pasta do seu computador.
2. Dê dois cliques em **`ABRIR-CRIADOR-DE-FIGURINHAS.bat`**.
3. Aguarde a preparação inicial. O navegador abrirá o criador.

O atalho verifica Node.js/npm, FFmpeg/ffprobe e seus codecs. Instala ferramentas
ausentes pelo WinGet; se necessário, usa pacotes locais com verificação SHA256,
sem precisar alterar o PATH permanentemente. Instala as dependências e prepara
o `.env` somente se ele ainda não existir. Mantenha a janela aberta enquanto estiver usando.
Para fechar o programa, pressione **Ctrl+C** nessa janela.

### macOS

Abra **`ABRIR-CRIADOR-DE-FIGURINHAS.command`**, ou execute:

```sh
bash iniciar-macos.sh
```

O inicializador usa o Homebrew para instalar Node.js LTS e `ffmpeg-full` quando faltarem.
Se o Homebrew ainda não estiver instalado, inicia o instalador oficial. O macOS
pode pedir sua senha ou a instalação das ferramentas de desenvolvimento.
Se o arquivo `.command` não tiver permissão de execução após baixar o ZIP, use
o comando acima no Terminal.

### Linux

```sh
bash iniciar-linux.sh
```

Detecta as ferramentas existentes. Quando necessário, baixa Node.js LTS oficial
e FFmpeg completo para `.ferramentas/`, conferindo SHA256. Para utilitários básicos
ausentes, usa apt, dnf, pacman ou zypper. Os pacotes locais atendem Linux com glibc
em x86_64 e ARM64; distribuições antigas ou baseadas em musl podem exigir preparação manual.

Para apenas preparar, sem abrir o criador:

```powershell
.\scripts\iniciar.ps1 -SoPreparar
```

```sh
bash iniciar-linux.sh --so-preparar
# No macOS: bash iniciar-macos.sh --so-preparar
```

### Pelo terminal

Dentro da pasta do projeto:

```sh
npm ci
npm start
```

O endereço padrão é **[http://127.0.0.1:4320](http://127.0.0.1:4320)**. Se a porta
estiver ocupada, o programa mostra e usa a próxima disponível. Nas outras vezes,
basta executar `npm start`.

## Crie sua primeira figurinha

1. **Escolha o vídeo.** Arraste um vídeo com áudio para a página ou clique para
   escolher um arquivo. A prévia aparecerá no editor.
2. **Marque o trecho.** Arraste as pontas da linha do tempo. Você pode usar até
   30 segundos por figurinha.
3. **Ajuste a imagem.** Arraste o quadrado para enquadrar. Use **Inteiro** quando
   quiser mostrar todo o quadro.
4. **Personalize.** Preencha **Nome da figurinha** e **Autor**. O nome aparece
   como nome do pacote no WhatsApp. O autor padrão é **Criador de Figurinhas do Pilas**.
   O campo **Nome do arquivo** organiza a figurinha na biblioteca.
5. **Clique em Criar figurinha.** Aguarde a conversão. O resultado fica salvo e
   selecionado na biblioteca. Clique na prévia para ver e ouvir antes de enviar.

### Modo avançado

Abra **Modo avançado** no editor para escolher o que acontece com a imagem e o som:

| Controle | O que muda |
| --- | --- |
| **Automático: qualidade ou fluidez** | Qualidade é o padrão. Fluidez dá preferência a mais quadros por segundo. |
| **Manual** | Usa a qualidade e os FPS escolhidos. Só ajusta para caber quando você autorizar. |
| **Sem perda** | Usa WebP lossless, sem descarte pelo codec. O recorte e o redimensionamento escolhidos continuam valendo. |
| **Entrada** | Mostra a resolução da fonte e permite redimensionar antes do processamento; zero mantém a origem. |
| **Imagem de saída** | Define o conteúdo dentro da tela da figurinha; a tela final permanece em 512×512. |
| **FPS, qualidade e esforço** | Controla fluidez, qualidade WebP de 0 a 100 e esforço do encoder. |
| **Qualidade mínima** | Vazio usa a escolha automática. Um valor informado é um piso que o criador respeita. |
| **Áudio** | Permite ajustar bitrate, canais e volume. |
| **Tamanho máximo** | Define um orçamento menor, até o teto de 1 MB do perfil com som. |

Um vídeo precisa ser convertido para WebP. **Sem perda** evita a compressão com
perdas nessa conversão; não promete que um arquivo muito grande caiba no WhatsApp.
No manual e no lossless, o criador informa quando o resultado não cabe, sem baixar
a qualidade escondido.

### WebP + OGG: use arquivos já preparados

Escolha **WebP + OGG**, selecione a imagem e o áudio e escolha a prioridade:

- **Priorizar a figurinha:** mantém toda a animação. Corta o áudio que sobra ou
  completa com silêncio quando o som é menor, sem alterar o volume.
- **Priorizar o áudio:** mantém o áudio inteiro e repete a animação até completar
  sua duração. Uma figurinha de 20 s com áudio de 30 s vira 20 s + os primeiros
  10 s da animação.

Esse modo **não recomprime a imagem**. Se o WebP já serve e não precisa mudar de
duração ou metadados, seus bytes são preservados. Para repetir ou cortar a
animação, o criador reutiliza os quadros codificados e ajusta apenas a sequência
e os tempos. A opção de manter nome e autor do arquivo vem marcada.

Se o tamanho, as dimensões ou a composição dos quadros impedirem uma importação
segura sem recodificar, o criador explica o problema. O áudio só é convertido
quando precisa adequar formato ou duração; um OGG/Opus mono compatível já pronto
pode ser mantido integralmente.

### Envie para você ou para um grupo

Na seção **Conexão**, clique em **Conectar WhatsApp**. No celular, abra
**Aparelhos conectados → Conectar um aparelho** e escaneie o QR code.

Depois, selecione as figurinhas na biblioteca e escolha **Destino**:

- **Você mesmo** vem como padrão.
- Seus grupos aparecem na mesma lista, inclusive um grupo só seu.
- O botão ao lado da lista atualiza os grupos.

Clique em **Enviar** para confirmar o envio. Se o grupo não estiver mais
disponível ou você não tiver permissão para enviar nele, escolha outro destino.

### Log de atividades retrátil

Clique em **Log de atividades** para abrir ou recolher o histórico. Ele registra
upload, análise do vídeo, cada tentativa de conversão, qualidade/FPS escolhidos,
tempo das etapas, tamanhos finais, importação do par, conexão, reconexões e envios.
Os registros continuam sendo guardados enquanto o painel está fechado.

O histórico fica na memória desta execução, limitado aos últimos 1.000 eventos.
Use **Copiar** para guardar os detalhes de um problema e **Limpar** para começar
uma nova conferência. Dados de autenticação são ocultados.

## Como funciona a compressão

O tamanho do vídeo original e o tamanho da figurinha são coisas diferentes.
O criador recebe o arquivo no disco e trabalha apenas com o trecho escolhido;
o limite de 16 MB de uma mensagem recebida não é imposto ao arquivo original.

O compressor analisa pequenas amostras do começo, meio e fim do trecho para
escolher a compressão. Depois gera a figurinha e confere o tamanho real do WebP,
incluindo o nome e o autor. Isso evita converter o vídeo inteiro várias vezes
só para descobrir qual ajuste cabe.

O objetivo é **comprimir só o necessário, preservando a imagem**. O automático
favorece detalhes e qualidade antes de insistir em muitos FPS com uma imagem
degradada. A prioridade em fluidez continua disponível no modo avançado. Vídeos
leves que já cabem usam qualidade 100 e os FPS da fonte, até 60 fps.

O compressor compara estrutura, cores e saturação das amostras, incluindo uma
análise de detalhes em 256 px. Confirma o tamanho do arquivo completo e tenta
recuperar qualidade quando sobra espaço, mantendo nome e autor no limite de 1 MB.
As amostras orientam a busca; o arquivo real decide se o resultado cabe.

A biblioteca mostra os FPS médios; a prévia também informa a quantidade de quadros. O WebP
pode juntar quadros iguais e aumentar sua duração, preservando o ritmo sem guardar
repetições idênticas; por isso a média de quadros únicos pode ser menor que os FPS
da fonte.

A análise é uma aproximação visual e não garante que todo texto pequeno continue
legível. Quando for preciso comprimir mais, o criador avisa: veja e ouça a prévia
antes de enviar. Só pede um trecho menor quando nenhuma alternativa testada cabe
no limite com as verificações de cores e estrutura aprovadas.

| Resultado | Limite usado pelo criador |
| --- | --- |
| Duração com som | Até **30 segundos** |
| Imagem da figurinha | **512 × 512 px** |
| WebP animado com nome e autor | Até **1 MB** |
| Áudio | **Ogg/Opus**, sincronizado com o trecho |
| Trechos difíceis | Alternativas de detalhes, qualidade e quadros/s, com verificação visual nas amostras |

Esses são os limites do **perfil com som deste aplicativo**. Para figurinhas
comuns, a documentação oficial exige **512×512**, até **100 KB** para estáticas,
**500 KB e 10 segundos** para animadas e pelo menos **8 ms por quadro**.
O perfil experimental de 1 MB/30 s com som pode variar conforme a versão e o
aparelho; não é um limite oficial universal de figurinhas.
Fontes: [requisitos oficiais de figurinhas](https://github.com/WhatsApp/stickers/blob/main/Android/README.md#sticker-art-and-app-requirements)
e [formatos de mídia da Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/media).

Vídeos com muito movimento ou ruído exigem mais compressão. Um trecho menor
costuma preservar mais detalhes. O tempo de criação também depende do vídeo e
do computador; confira o resultado antes de enviar. A análise avançada requer um
FFmpeg recente, capaz de ler WebP animado.

O projeto usa o encoder WebP do FFmpeg, baseado na biblioteca oficial do Google.
Os testes comparativos com `img2webp` não justificaram uma dependência adicional;
o ganho principal veio da escolha dos ajustes. Referências técnicas:
[WebP do FFmpeg](https://ffmpeg.org/ffmpeg-codecs.html#libwebp),
[img2webp](https://developers.google.com/speed/webp/docs/img2webp) e
[SSIM do FFmpeg](https://ffmpeg.org/ffmpeg-filters.html#ssim).

## Seus arquivos e sua conexão

A conversão acontece **localmente**, com o FFmpeg. Os vídeos não são enviados a
um serviço externo de conversão. O WhatsApp é usado quando você conecta a conta
e envia as figurinhas.

| Pasta ou arquivo | Para que serve |
| --- | --- |
| `saida/` | Figurinhas e áudios salvos na biblioteca. |
| `estudio/tmp/` | Vídeos temporários do editor; expiram após seis horas. |
| `estudio/thumbs/` | Miniaturas da biblioteca. |
| `estudio/sessao/` | Login local do WhatsApp. **Não compartilhe.** |
| `estudio/config.json` | Preferências locais de conexão. |
| `.env` | Configuração deste projeto. |

Esses arquivos locais ficam fora do Git. A sessão é guardada para as próximas
aberturas; **Desconectar** a preserva, enquanto **Sair da conta** desvincula o
aparelho e exige um novo QR code.

> A conexão usa um cliente não oficial do WhatsApp. O WhatsApp pode encerrar a
> sessão ou restringir a conta; evite envios em massa e prefira uma conta separada.

## Configuração

Se quiser alterar os padrões, copie `.env.example` para `.env` e ajuste:

```dotenv
STICKER_PACK_NAME=Criador de Figurinhas do Pilas
STICKER_PUBLISHER=Criador de Figurinhas do Pilas
ESTUDIO_PORT=4320
FFMPEG_PATH=
FFPROBE_PATH=
```

Os campos de nome e autor também podem ser editados na interface para cada criação.
Se FFmpeg ou ffprobe não estiverem no PATH, use o caminho completo dos executáveis.
Reabra o programa após alterar o `.env`.

## Desenvolvimento

```sh
npm run typecheck   # verifica os tipos
npm test            # executa os testes com FFmpeg
npm run check       # tipos e testes
```

Para iniciar sem conectar o WhatsApp nem abrir o navegador automaticamente:

```sh
npm start -- --no-connect --no-open
```

```text
src/                 Conversão, WebP e envio da figurinha com som
estudio/lib/         Mídia, biblioteca, configuração e conexão
estudio/public/      Interface do editor e da biblioteca
estudio/server.ts    Servidor HTTP local
test/                Testes com mídia e conexões simuladas
scripts/             Instaladores e inicializadores das três plataformas
docs/                Imagens da documentação
```

## Licença e créditos

Criado por **JOSÉ PILAS**. Distribuído sob a [Mozilla Public License 2.0](LICENSE).

Parte do núcleo de mídia e da integração com WhatsApp deriva do trabalho de
Gabriel Fonseca Silva no projeto `whatsapp-figurinhas-com-som`. Os avisos originais
foram preservados em [LICENSES/upstream-MIT.txt](LICENSES/upstream-MIT.txt).
Veja [NOTICE](NOTICE) para os créditos e a origem desse código.
