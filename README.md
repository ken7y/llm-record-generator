# LLM Record Generator

A full-stack application that lets users send prompts to an LLM and manage the generated records (view, edit, delete).

## Tech Stack

- **Frontend:** React + Vite, TanStack React Query, Zod
- **Backend:** Express + TypeScript, Drizzle ORM, better-sqlite3
- **LLM:** DeepSeek (deepseek-chat) via OpenAI-compatible API

## Setup

```bash
# 1. Install all dependencies and run DB migrations
npm run setup

# 2. Add your API key
cp backend/.env.example backend/.env
# Edit backend/.env and set OPENAI_API_KEY

# 3. (Optional) configure frontend API URL — defaults to http://localhost:3001/api
cp frontend/.env.example frontend/.env

# 4. Start both frontend and backend
npm run dev
```

Open http://localhost:5173

## Usage

1. Enter a prompt in the text area and click **Generate Records**
2. The LLM generates structured records displayed as cards
3. Click **Edit** to modify a record's title or description
4. Click **Delete** to remove a record
5. Modify the prompt and re-submit to generate new records (previous records are automatically deleted)

## Testing

```bash
npm test                    # run all tests (backend + frontend)
cd backend && npm test      # backend only
cd frontend && npm test     # frontend only
```

## Architecture

![Architecture](assets/architecture.png)

## Request Flows

### Generate Records

![Generate Flow](assets/generate-flow.png)

### Re-run Prompt

![Re-run Flow](assets/rerun-flow.png)

## Database Schema

![Schema](assets/schema.png)
