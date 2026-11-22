# Músicas da Formatura — React + Google Drive & Planilhas

Aplicação em **React (Vite)** integrada ao **Google Drive + Google Planilhas (via Google Apps Script)** para coletar as músicas dos formandos separadas automaticamente em **pastas por local** (ex.: `Mansidão`, `Aroeiras`, ou quantos locais você configurar), com cada arquivo renomeado com o **nome do aluno**.

## Estrutura criada automaticamente no Google Drive

```text
📁 Músicas da Formatura (sua pasta principal)
├── 📁 Mansidão
│   ├── 🎵 Maria Silva.mp3
│   └── 🎵 Maria Silva (2).mp3
└── 📁 Aroeiras
    ├── 🎵 João Souza.mp3
    └── 🎵 Ana Clara.m4a
```

E na **Planilha Google** (`Envios`), cada envio grava automaticamente:
`ID | Data de Envio | Local / Pasta | Nome do Formando | Telefone | Nome do Arquivo | Arquivo Original | Tamanho | MIME | File ID | Link no Drive`.

---

## Recursos incluídos

- **Formulário público (`#/`)**:
  - Escolha do **Local / Pasta** (ex.: `Mansidão`, `Aroeiras`)
  - Nome completo com prévia em tempo real (`Mansidão / Maria Silva.mp3`)
  - Telefone/WhatsApp com máscara brasileira
  - Upload com arrastar e soltar + player de prévia antes de enviar
  - Validação de formato (`MP3`, `WAV`, `M4A`, `OGG`) e tamanho máximo (`20 MB`)
  - Renomeação única por pasta (`Nome (2).mp3`, `Nome (3).mp3`)
- **Painel Admin protegido por senha (`#/admin`)**:
  - Autenticação validada no servidor do Google Apps Script
  - Abas de filtro por pasta/local (`Todos`, `Mansidão`, `Aroeiras`...) + busca + ordenação
  - Player integrado para conferir as músicas
  - Download individual com o nome do aluno
  - **Baixar Todas (.ZIP)**: gera o `.zip` já organizado em subpastas por local + planilha `lista_formandos.csv`
  - **Editar / Mover**: renomeia o arquivo e/ou move para outra pasta diretamente no Google Drive e na Planilha
  - Botões diretos para abrir a **Pasta no Drive** e a **Planilha Google**

---

## 1. Rodar localmente agora (Modo Demonstração)

```bash
npm install
npm run dev
```

Abra o endereço mostrado no terminal (normalmente `http://localhost:5173`):
- **Formulário dos alunos:** `http://localhost:5173/`
- **Painel Admin:** `http://localhost:5173/#/admin` (senha padrão no modo demonstração: `formatura2026`)

---

## 2. Conectar ao Google Drive + Planilha (100% grátis)

### Passo 1 — Criar pasta no Drive e Planilha
1. Crie uma pasta no seu Google Drive (ex.: `Músicas da Formatura 2026`).
2. Abra a pasta e copie o **ID da pasta** na barra de endereço:
   `https://drive.google.com/drive/folders/SEU_ID_AQUI`
3. Crie uma nova **Planilha Google** (ex.: `Controle Músicas Formatura`).

### Passo 2 — Instalar o Apps Script
1. Na Planilha, clique em **Extensões → Apps Script**.
2. Apague o conteúdo inicial e cole todo o código de [`google-apps-script/Code.gs`](google-apps-script/Code.gs).
3. No início do arquivo, preencha:
   - `ROOT_FOLDER_ID`: o ID da pasta do Drive
   - `ADMIN_PASSWORD`: a senha que você quer usar no Painel Admin
   - `ALLOWED_LOCATIONS`: a lista de locais/pastas (ex.: `['Mansidão', 'Aroeiras']` — adicione quantos quiser!)
4. Salve (`Ctrl + S`).

### Passo 3 — Publicar como Web App
1. Clique em **Implantar → Nova implantação**.
2. Em "Selecionar tipo", escolha **App da Web**.
3. Configure:
   - **Executar como:** `Eu`
   - **Quem pode acessar:** `Qualquer pessoa`
4. Clique em **Implantar**, autorize as permissões do Drive e Planilha e copie a **URL do App da Web** (termina em `/exec`).

### Passo 4 — Ligar o React ao Apps Script
1. Copie `.env.example` para `.env` na raiz do projeto.
2. Preencha as variáveis:

```env
VITE_APPS_SCRIPT_URL=https://script.google.com/macros/s/SUA_URL/exec
VITE_EVENT_NAME=Formatura 2026
VITE_LOCATIONS=Mansidão,Aroeiras
```

*(Se quiser adicionar mais locais depois, basta adicionar o nome separado por vírgula em `VITE_LOCATIONS` e em `ALLOWED_LOCATIONS` no `Code.gs`.)*

---

## 3. Publicar o site grátis (Vercel ou Netlify)

1. Rode `npm run build` para gerar a pasta `dist/`, **ou** conecte seu repositório GitHub direto na **Vercel** ou **Netlify**.
2. Nas configurações do projeto na Vercel/Netlify, adicione as mesmas variáveis de ambiente (`VITE_APPS_SCRIPT_URL`, `VITE_LOCATIONS`, `VITE_EVENT_NAME`).
3. Compartilhe o link gerado no WhatsApp dos formandos!
