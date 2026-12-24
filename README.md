# AI_MAIZE_DISEASE_SYSTEM

## Farmer Web Push setup

Web Push is optional and disabled until the backend receives all three VAPID
environment variables documented in [.env.example](./.env.example):
`WEB_PUSH_VAPID_PUBLIC_KEY`, `WEB_PUSH_VAPID_PRIVATE_KEY`, and
`WEB_PUSH_VAPID_SUBJECT`. Generate a P-256 key pair as shown there, mount the
private PEM file securely for the backend and set `WEB_PUSH_VAPID_PRIVATE_KEY`
to its path, and run the new migration
[`20261105_farmer_web_push.sql`](./backend/migrations/20261105_farmer_web_push.sql)
against PostgreSQL. Install backend requirements after deployment; the pinned
`pywebpush` package implements Web Push encryption and VAPID.

Farmers enable push explicitly in Profile → notification preferences. Push
requires HTTPS, a supported browser with the existing MaizeCare service worker,
and notification permission. Push payloads contain only a generic update and
open the authenticated farmer dashboard. Delivery is not considered verified
until tested with a real browser subscription and valid deployment VAPID keys.

## Extension-agent onboarding

Extension agents are created by an administrator in the Admin Dashboard and
must be assigned to exactly one woreda. Before deploying the onboarding code,
apply [`20261107_extension_agent_onboarding.sql`](./backend/migrations/20261107_extension_agent_onboarding.sql)
to PostgreSQL. The unified geography importer obtains Region, Zone, and Woreda
records from Open Admin Data (CC BY 4.0) and requires an attributed, complete
Kebele JSON snapshot using
[`backend/data/geography/kebeles.schema.json`](./backend/data/geography/kebeles.schema.json).
No nationwide Kebele data is bundled because the reviewed ArcGIS layer has
unresolved identity, parent-link, completeness, and licensing issues. Do not
invent rows or treat that layer as an import-ready dataset.

Until a verified dataset is supplied, an administrator can type a Kebele name
when creating an Extension Agent. The backend records or reuses that name under
the selected Woreda with a stable database ID; farmer registration accepts a
typed name only when it matches a recorded Kebele in the selected Woreda.
This is administrator-entered local data, not an authoritative nationwide
Kebele dataset, and public registration cannot create geography records.

From the repository root, preview (dry-run is the default):

```powershell
venv\Scripts\python.exe -m backend.scripts.import_geography --kebele-data path\to\verified-kebeles.json
```

Apply validated upserts without deleting existing geography:

```powershell
venv\Scripts\python.exe -m backend.scripts.import_geography --kebele-data path\to\verified-kebeles.json --apply
```

Controlled replacement requires a complete validated dataset, a new backup
path, and an explicit local-development database confirmation. Preview the
replacement mapping and reference summary without writing:

```powershell
venv\Scripts\python.exe -m backend.scripts.import_geography --kebele-data path\to\verified-kebeles.json --replace
```

After reviewing that preview, the replacement command is:

```powershell
venv\Scripts\python.exe -m backend.scripts.import_geography --kebele-data path\to\verified-kebeles.json --apply --replace --confirm-database ai_maize_disease --backup backend\backups\geography-before-replacement.json
```

The importer accepts only local PostgreSQL `ai_maize_disease`; it refuses
`ai_maize_disease_test`, production, remote, and non-PostgreSQL targets. A
replacement writes a JSON snapshot of geography and account/history/discussion
geography references to the requested backup path before making changes. Keep
that backup outside version control and verify it exists before the operation.
If replacement fails before commit, its database transaction is rolled back.
After an intentional commit, there is no automated restore command: stop
application writes, preserve the JSON snapshot and current database state, then
have a reviewer restore the saved geography and reference rows in a separately
reviewed transaction (upsert parents before children, restore references before
removing replacement-only rows, and validate all foreign keys before commit).
Do not restore by dropping tables or resetting accounts. Unmapped references
or unsafe parent-hierarchy changes stop replacement without committing.

Open Admin Data's currently documented Ethiopia levels are Region, Zone, and
Woreda; Kebele import remains blocked until a complete normalized dataset with
stable IDs, exact existing Woreda IDs, attribution, version, and license is
supplied. Unmatched legacy Extension Agent text assignments remain unchanged
and require administrator review.

Email activation requires the backend SMTP settings in
[.env.example](./.env.example); SMS activation uses the existing SMS provider
configuration. Do not enable email as an administrator-selected method until
SMTP delivery has been configured and tested.
