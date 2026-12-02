# shipsafe

A security check for apps built with AI tools (Claude, Lovable, Bolt, Cursor, v0…).

`shipsafe` looks at **your own project folder** and finds the mistakes that AI-generated apps
make most often: API keys pasted into the code, the Supabase admin key shipped to the browser,
database tables that anyone can read. Every finding comes with a plain-language explanation,
step-by-step fix, and a **ready-to-paste prompt** you can give to Claude or Lovable so they
fix it for you.

It is made for people who build apps without being security experts. No jargon needed.

## Usage

Run it in your project folder (requires Node.js 22 or newer):

```sh
npx shipsafe
```

Or point it at a folder:

```sh
npx shipsafe path/to/my-app
```

| Option                           | What it does                                                                        |
| -------------------------------- | ----------------------------------------------------------------------------------- |
| `--format <pretty\|json\|sarif>` | Output format: text (default), JSON, or SARIF 2.1.0 for CI and GitHub code scanning |
| `--json`                         | Same as `--format json`                                                             |
| `--lang <en\|es>`                | Report language: English (default) or Spanish                                       |
| `--version`                      | Show the version                                                                    |
| `--help`                         | Show help                                                                           |

SARIF maps critical and high findings to `error`, medium to `warning` and low to `note`, and puts
each rule's fix in `help`. Secrets stay masked there too.

**Exit codes:** `0` when there are no critical or high findings, `1` when there are (so you can
use it in CI), `2` on errors such as a missing folder.

## Example output

```
shipsafe v0.1.0 · 13 files scanned in my-app

  Score 25/100   4 critical · 1 high · 0 medium · 0 low

────────────────────────────────────────────────────────────────────────────────

  CRITICAL   SECRET-001  API key written directly in the code  (2 places)

   src/lib/ai.ts:1
     const OPENAI_API_KEY = 'sk-proj-****…0000';
   src/lib/claude.ts:2
     'x-api-key': 'sk-ant-****…0000',

   What's wrong
     A secret API key is pasted straight into a file. Anyone who can see your
     code (a public repo, a teammate, or the browser if this file ends up in
     your website) can copy it and use your account: spend your credits, read
     your data or rack up charges in your name. Deleting the line is not enough,
     because the key stays in your git history and in any copy already made.

   How to fix it
     1. Revoke (delete) the exposed key now in the provider dashboard and create
        a new one.
     2. Do not put the new key in browser code, not even through an environment
        variable. In Vite, Next.js and Create React App, variables that start
        with VITE_, NEXT_PUBLIC_ or REACT_APP_ are copied into your website, so
        the key would still be public.
     3. Move the call to the provider to a backend: a Supabase Edge Function or
        an API route on your server. Save the key there as a server secret (for
        example with "supabase secrets set").
     4. Make your frontend call that backend instead of calling the provider
        directly.

   Prompt to fix it (paste it into Claude, Lovable, Cursor…)
     Before changing any code, remind me to revoke these exposed API keys in
     each provider's dashboard and create new ones: they have been exposed, so
     removing them from the code is not enough.
     - OpenAI key starting with sk-proj-****…0000:
       https://platform.openai.com/api-keys
     […]
```

The score goes from 0 to 100. Each rule with findings lowers it (critical −30, high −15,
medium −5, low −2), and any critical finding caps it at 40. When something could not be checked
(for example, a Supabase project with no SQL migrations, so Row Level Security cannot be
verified), the report says so right below the score. A 100/100 never hides what was not checked.

## Your code never leaves your computer

- `shipsafe` runs entirely on your machine. It makes **no network requests** and has **no
  telemetry**.
- It only scans local folders you point it at. It does not scan websites or URLs.
- Secrets are **always masked** (`sk-ant-****…a1b2`): in the terminal, in the JSON output and in
  the fix prompts. A full key is never printed.
- It respects your `.gitignore` and skips `node_modules`, `.git`, binary files and files larger
  than 1 MB.
- Inside a git repository it checks (with `git ls-files`, locally) whether each `.env` file with a
  finding is versioned. If it is, the report says the secret is already exposed in the repository
  and must be rotated; if it only exists on your computer, it tells you to add it to `.gitignore`.
  A `.env` that was committed before being added to `.gitignore` is still scanned.

To report a security problem privately, see [SECURITY.md](SECURITY.md).

## Rules

| ID         | Severity                       | What it finds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SECRET-001 | critical / medium              | API keys written directly in the code: Anthropic, OpenAI, Stripe live, AWS and GitHub. Placeholders like `sk-xxxx` are ignored. In tests, fixtures and Markdown docs it is medium: probably an example, but a real key there is exposed too. The fix depends on where the key is: browser code must move the call to a backend, server code should read it from an environment variable.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| SECRET-002 | critical / high / medium / low | App secrets that are weak or written in the code: `JWT_SECRET`, `SESSION_SECRET`, Django/Flask `SECRET_KEY`, Laravel `APP_KEY`, Rails `secret_key_base`, default admin passwords, `jwt.sign(..., 'secret')`, `session({ secret: ... })` and default values such as `process.env.JWT_SECRET ?? 'secret'`. With them anyone can forge a login session. Well-known values (from tutorials) are critical; short or hardcoded ones are high, and so is anything in a local `docker-compose` file (but not in `*prod*` compose files or Dockerfiles). `.env.example` and development-only config are ignored. In tests, fixtures and Markdown docs it is medium, and obvious placeholders there are ignored. A `.env` that only points to localhost is medium, and e2e tests or maintenance scripts that only point to localhost are low. A default value for a missing variable is ignored when the same file stops the app if that variable is missing. |
| SECRET-003 | critical / medium / low        | Database connection URLs with the password written in them (`postgres://`, `postgresql://`, `mysql://`, `mariadb://`, `mongodb://`, `mongodb+srv://`, including the Supabase pooler) in files of the repository or in browser code. A `.env` or server file that git does not track is where the URL should be and is not reported. Placeholders such as `[YOUR-PASSWORD]`, `<password>`, `${DB_PASSWORD}` or `TU_CONTRASEÑA`, and made-up hosts (`db.SEU_PROJETO.supabase.co`, a Supabase host without a real project ref) are ignored. Low when the host is your own machine (localhost, 127.0.0.1, a docker-compose service); medium in tests and docs. The fix starts by resetting the database password in the Supabase dashboard.                                                                                                                                                                                                             |
| SECRET-004 | critical / medium / low        | Private keys (`-----BEGIN ... PRIVATE KEY-----`: PKCS#8, RSA, EC, OpenSSH, encrypted, PGP) in files of the repository, also inside JSON (Firebase/Google service accounts) or code strings. Public keys and certificates are ignored, and so are markers without a real key body (code that checks the marker, templates, placeholders). Key files that git does not track are not reported. Medium in tests, fixtures and docs; low for local development certificate keys (`localhost-key.pem`, `*.local-key.pem`, as made by mkcert). Only the marker is shown, never the key.                                                                                                                                                                                                                                                                                                                                                                   |
| SUPA-001   | critical / medium / low        | The Supabase `service_role` (admin) key exposed: hardcoded (JWT or `sb_secret_`) in any file of the repository, including Edge Functions, server code, SQL and committed `.env` files; read from public env vars such as `import.meta.env.VITE_SUPABASE_SERVICE_ROLE_KEY` in browser code; or stored in a `VITE_`/`NEXT_PUBLIC_` variable, even in a gitignored `.env`, since the build publishes those. Medium in tests and docs. Low in a `.env` file that git does not track and without a public prefix: the key is where it should be, it just must never be committed. The public local-development key (`supabase-demo`) is ignored.                                                                                                                                                                                                                                                                                                         |
| SUPA-002   | high / medium                  | Tables in your Supabase migrations (`supabase/migrations/`, `supabase/schema.sql`, `supabase/schemas/`) that are created without `enable row level security` (or have it disabled later). Loose `.sql` files right in `supabase/` (e.g. `RUN_ME.sql`) are medium, since they may never have been run; a schema dump in the root (`supabase_export*.sql`, `schema.sql`) that enables RLS on a table clears it. Other SQL (Prisma migrations, rollbacks, tests, `*backup*` folders) is not read. Reported as _probable_, since RLS can also be enabled from the Supabase dashboard. Only checked when your browser code uses the Supabase SDK; warns when there are no migrations to check, and lists the tables in `src/integrations/supabase/types.ts` that no migration creates.                                                                                                                                                                   |

More rules are planned: `.env` files not ignored by git, secrets in `VITE_*`/`NEXT_PUBLIC_*`
variables, Firebase rules open to everyone, source maps in production builds and dangerous code
such as `eval`.

## Development

```sh
npm install
npm test        # vitest
npm run lint    # eslint + prettier
npm run build   # compiles to dist/
node dist/cli.js test/fixtures/vulnerable-vite-supabase
```

All keys in the test fixtures are fake (`FAKE-TEST`).

## License

[MIT](LICENSE)

The SARIF 2.1.0 schema used by the tests is © OASIS Open; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
