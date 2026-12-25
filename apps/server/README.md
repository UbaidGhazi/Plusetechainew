# Deskavo server (Python)

The API and the website, WhatsApp and phone agents: FastAPI, Postgres, LangGraph.

## Set up once (Python 3.12 or newer)

Keep the virtual environment outside OneDrive.

```powershell
python -m venv $HOME\.venvs\deskavo
& $HOME\.venvs\deskavo\Scripts\pip install -r apps/server/requirements.txt pytest pytest-asyncio ruff pixeltable-pgserver
```

## Run

- `npm run dev`: this server on 3001 and the website on 5173, with the settings in `.env`
- `node scripts/server.js demo`: sample data in a throwaway database, password "demo"
- `npm run server:test`: the tests, on a throwaway database

`tests/test_same_as_before.py` compares every answer with the old JavaScript server (`apps/api`). Both go once the old one is no longer needed.
