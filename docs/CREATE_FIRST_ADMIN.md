# Create the first administrator

The repository includes `backend/create_admin.py`, a one time command that uses the configured Flask application and the existing `User` model. It prompts for a phone number, name, and hidden password; it applies the existing password validation and bcrypt hashing. It refuses if any admin or the chosen phone number already exists. A PostgreSQL advisory transaction lock prevents two simultaneous bootstrap runs from both succeeding. No HTTP route is added.

Public registration remains farmer only. Although request data can include a `role`, registration routes through the existing service, which rejects roles other than farmer.

## Configure production access

1. Obtain the production `DATABASE_URL` from Render's private environment settings or Neon console. Never paste it into chat, source control, command-line arguments, or screenshots.
2. Open **Command Prompt** and change to the repository folder:

   ```cmd
   cd /d D:\Projects\AI_MAIZE_DISEASE_SYSTEM
   ```

3. Set the URL only in the current CMD session using a secure local workflow. `set` does not echo the value when entered interactively:

   ```cmd
   set /p DATABASE_URL=Paste production DATABASE_URL here (input is visible):
   set FLASK_ENV=production
   ```

   Because CMD displays typed input, do not use this prompt in a shared screen or recording. Prefer a protected local `.env` file ignored by Git, or a secure secrets manager that injects `DATABASE_URL` into the process. Avoid placing the URL directly in a command, where it can be saved in shell history. The app reads `DATABASE_URL` from its environment (or local dotenv configuration).

## Run bootstrap

With the project's Python environment active, run:

```cmd
python -m backend.create_admin
```

For example, if using the repository virtual environment:

```cmd
.venv-tfjs-convert\Scripts\activate
python -m backend.create_admin
```

Enter an Ethiopian mobile number and the administrator's full name. The password and confirmation are requested with hidden input. The command reports success without printing the password or database connection. It creates no data unless the checks pass. When finished, clear the temporary environment variable:

```cmd
set DATABASE_URL=
set FLASK_ENV=
```

## Verify login

Use the production frontend login with the phone number and password you entered, or send a POST request to `https://ai-maize-disease-system.onrender.com/api/auth/login` with JSON fields `phone_number` and `password` from a private terminal. Do not place the password in a saved script or command history. Confirm the returned account has the admin role through the authenticated application.

## If an admin already exists

The command exits without creating another admin. Use the existing administrator account and its normal account recovery process. Do not delete users or edit production rows to rerun bootstrap.
