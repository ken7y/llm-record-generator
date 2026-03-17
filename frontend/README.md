# Frontend

React + Vite SPA with TanStack React Query for server state management.

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start Vite dev server |
| `npm run build` | Type-check + production build |
| `npm run lint` | Run ESLint |
| `npm test` | Run tests (Vitest + React Testing Library) |

## Project Structure

```
src/
├── main.tsx              # App entrypoint + QueryClient setup
├── App.tsx               # Root layout (sidebar + main content)
├── api.ts                # API client with Zod response validation
├── schema.ts             # Shared Zod types (Prompt, RecordItem)
├── hooks/
│   └── usePromptManager.ts  # All query/mutation logic in one hook
├── components/
│   ├── PromptForm.tsx       # Prompt textarea + submit button
│   ├── PromptHistory.tsx    # Sidebar prompt list
│   ├── RecordCard.tsx       # View/edit/delete a single record
│   └── RecordList.tsx       # Record list + loading skeletons
└── __tests__/
    ├── usePromptManager.test.ts  # Hook integration tests
    ├── RecordCard.test.tsx       # Component tests
    ├── helpers.ts                # QueryClient wrapper
    └── setup.ts                  # jest-dom matchers
```
