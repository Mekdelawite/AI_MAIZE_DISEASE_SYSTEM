# Production geography setup

The registration form reads `/api/auth/geography` from the configured API base URL. Regions, zones and woredas come from database tables. Kebele options include verified records only.

Use a reviewed database backup before applying migrations or seed data. These commands are manual and must run in an environment with the intended `DATABASE_URL` already set. Do not paste the connection string into commands or logs.

From the repository root, inspect the migration state first.

```sh
flask --app backend.app.main db current
flask --app backend.app.main db heads
```

After reviewing the pending migrations and confirming the target database, apply them with `flask --app backend.app.main db upgrade`.

Preview the additive seed before applying it.

```sh
python -m backend.scripts.seed_production_geography
python -m backend.scripts.seed_production_geography --apply --confirm-database DATABASE_NAME
```

Replace `DATABASE_NAME` with the actual database name. The script fetches regions, zones and woredas from Open Admin Data, validates parent links, and inserts missing rows in one transaction. Conflicting IDs or names stop the operation. Existing rows and relationships are preserved. A second run should report unchanged rows.

For Kebele data, supply an independently reviewed, attributed snapshot matching `backend/data/geography/kebeles.schema.json` using `--kebele-data PATH` on both commands. New rows from that reviewed snapshot are marked verified. Existing Kebele verification status remains unchanged. Without a snapshot, the seed covers the first three levels only.

Set `VITE_API_BASE_URL` in Vercel to `https://ai-maize-disease-system.onrender.com` and rebuild the frontend if the variable was absent or incorrect. Verify each dropdown and the parent-specific API response after deployment.
