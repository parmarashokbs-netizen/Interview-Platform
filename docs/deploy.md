# Put the demo online for free

| Service | Does | Free limits |
| --- | --- | --- |
| GitHub | Holds the code | |
| Supabase | Postgres database | Paused after a week without use. No automatic backups |
| Render | Runs the app, and Redis | Sleeps after 15 minutes without visitors; waking takes about a minute |
| Brevo | Sends emails | A daily limit |
| Google Gemini | The interviewer | About 15 requests a minute and 500 a day |

Never paste a key or password into a chat or a file in git. Type them only into Render, or into `.env.production` on your computer.

## 1. Supabase

1. Create a project at supabase.com. Choose the **Singapore** region, and save the database password. Use only letters and numbers in it: other characters break the address below.
2. Turn off the **Data API** in the project's API settings. This app does not use it.
3. In **Database settings**, under SSL, download the certificate. Save it in this project as `certs/supabase.crt`.
4. Press **Connect** and copy the **Session pooler** address (port **5432**). The "direct" address does not work from Render.
5. Put your password in it, and add this at the end:

   ```
   ?sslmode=verify-full&sslrootcert=certs/supabase.crt
   ```

   This is your `DATABASE_URL`.

## 2. Brevo

1. Sign up at brevo.com, then add and verify a **sender**: the address your emails come from.
2. Create an **API key** (not an SMTP key).
3. In **Security > Authorized IPs**, turn off blocking for the API. Render's addresses change, so Brevo could start refusing them.

Without your own domain, emails may land in spam.

## 3. GitHub

Create an empty repository, then push the code to it. It can be public: the keys and the real AI instructions (`prompts.private.mjs`) are never in git. Keep your own backup of that file.

## 4. Render

1. Sign up at render.com with GitHub, and allow it to read only this repository.
2. Choose **New > Blueprint** and select the repository. Render reads `render.yaml`.
3. Fill in what it asks for:

| Name | Value |
| --- | --- |
| `DATABASE_URL` | From step 1 |
| `GEMINI_API_KEY` | From aistudio.google.com |
| `BREVO_API_KEY` | From step 2 |
| `EMAIL_FROM` | The sender you verified |
| `APP_URL` | Your frontend's address. Until there is one, the address of this app on Render |

4. The first start fails, on purpose, with `prompts.private.mjs is missing`. Open the service, then **Environment > Secret Files**. Add a file named `prompts.private.mjs`, paste in the whole content of that file from your computer, and save. Render then deploys again. Do this again whenever you change the prompts.

Render makes `JWT_SECRET` itself. From now on, every push to `main` goes live if its build succeeds.

## 5. Check it

1. Open `https://YOUR-APP.onrender.com/health`. It must show `{"status":"ok"}`.
2. In Render's logs, look at `hops` in a line with `"event":"request"` for a normal visit to an `/api` address. If it is not 1, set `TRUST_PROXY_HOPS` in `render.yaml` to that number. If it is wrong, all students share one rate limit, or anyone can get around it.
3. Sign up with a real email address, and do one interview.

Until there is a frontend, the link in the email shows a "Not found" error. Copy the part after `#token=` and send it to `POST /api/auth/verify-email`.

To make yourself an admin, run this in Supabase's SQL editor:

```sql
UPDATE users SET role = 'admin' WHERE email = 'you@example.com';
```

## Back it up

Supabase's free plan keeps no backups. Create `.env.production` with one line, `DATABASE_URL=...` (git ignores it), then run this about once a week:

```powershell
New-Item -ItemType Directory -Force backups | Out-Null
docker run --rm --env-file .env.production -v "${PWD}:/work" -w /work postgres:17-alpine sh -c 'pg_dump $DATABASE_URL --schema=public --no-owner --no-privileges -Fc -f backups/demo.dump'
```

If it says the server version is newer, use that number instead of 17. The file holds private data, so delete old copies: accounts deleted since then are still in it.

Check that a backup really works by restoring it into a new, empty database on your computer:

```powershell
docker run -d --name restore-test -e POSTGRES_PASSWORD=pw -v "${PWD}/backups:/backups" postgres:17-alpine
docker exec restore-test pg_restore -U postgres -d postgres --clean --if-exists --no-owner /backups/demo.dump
docker exec restore-test psql -U postgres -c 'SELECT count(*) FROM users'
docker rm -f -v restore-test
```

## Add a frontend later

- Let the frontend's host forward `/api` to this app, so the browser sees one website. The login cookie is refused across two different websites, so students would be logged out after 15 minutes.
- Set `APP_URL` to the frontend's address. It also decides which website may call the API.
- Check `hops` again, because the frontend's host adds one.
- The frontend needs the pages `/verify-email`, `/reset-password` and `/forgot-password`.
- Tell students, before they sign up: "Your answers are sent to Google Gemini to be scored. On its free plan, Google may use them to improve its products. Do not enter real personal details."

## If something goes wrong

| Problem | Look at |
| --- | --- |
| The build fails at `migrate` | `DATABASE_URL`: the session pooler address, port 5432, the right password and ending. Is the Supabase project paused? |
| `Invalid environment settings` | The log names the setting to fix |
| No email arrives | Spam first, then Render's logs for `Brevo replied` |
| Interviews say "I had trouble with that" | Gemini's daily or per-minute limit |
| A new version is broken | Render > the service > **Rollback**. Database changes are not undone |
