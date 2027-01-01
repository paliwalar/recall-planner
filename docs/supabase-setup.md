# Setting up PDF extraction (Supabase + Claude)

The app uploads a PDF to a small server function, which sends it to the Claude API and returns learning objectives. The function exists so your Anthropic API key stays on the server and is never inside the app.

You do this once. All commands are for PowerShell, run from `c:\dev\recall-planner`. Docker is **not** needed.

## What you need

- A free Supabase account: <https://supabase.com>
- An Anthropic Console account with some credit: <https://platform.claude.com>

## 1. Get an Anthropic API key and set a spend limit

1. In the Anthropic Console, open **API keys** and create a key. Copy it (it starts with `sk-ant-`); it is shown only once.
2. Open **Limits** (under Settings/Billing) and set a low **monthly spend limit**, for example $10.

The spend limit is your real protection. The app secret in step 4 is built into the app, so it only stops casual misuse.

## 2. Create a Supabase project

1. In the Supabase dashboard choose **New project**. Any name and region; the database password is not used by this app, but save it somewhere.
2. When the project is ready, copy its **Project ID** (also called the reference). It is the random-looking part of the project URL: `https://<project-id>.supabase.co`. You can also find it under **Project Settings → General**.

## 3. Log in and link the project

```powershell
npx supabase login
```

Opens a browser window to log the command-line tool in to your Supabase account. The first run also asks to download the `supabase` tool; answer yes.

```powershell
npx supabase link --project-ref <project-id>
```

Tells the tool which project this folder belongs to. If it asks for the database password, you can press Enter to skip it.

## 4. Set the secrets

First make up a long random app secret. Paste this command into a **PowerShell window** and press Enter (it is a command to run, not something to put in a file):

```powershell
[guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
```

It prints 64 random letters and digits, for example `3f9a1c…e27b`. **That printed text is your app secret.** Copy it; you will use it twice: as `APP_SECRET` below, and in the `.env` file in step 7.

Then store the three secrets on Supabase (replace the placeholders):

```powershell
npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-your-key APP_SECRET=the-random-secret CLAUDE_MODEL=claude-haiku-5-5
```

- `ANTHROPIC_API_KEY`: the key from step 1.
- `APP_SECRET`: the random text you just made. The app must send the same value.
- `CLAUDE_MODEL`: which Claude model reads the PDFs. Start with `claude-haiku-5-5`.

Check they are there (values are hidden):

```powershell
npx supabase secrets list
```

## 5. Deploy the function

```powershell
npx supabase functions deploy extract-objectives --use-api --no-verify-jwt
```

- `--use-api` bundles the function on Supabase's servers, so Docker is not needed.
- `--no-verify-jwt` is needed because the app has no user logins; the function checks `x-app-secret` itself. (`supabase/config.jsonc` says the same thing.)

The function is now live at `https://<project-id>.supabase.co/functions/v1/extract-objectives`.

## 6. Test it with curl

Use any PDF on your PC, ideally a few pages of real notes:

```powershell
curl.exe -X POST "https://<project-id>.supabase.co/functions/v1/extract-objectives" `
  -H "x-app-secret: the-random-secret" `
  --form-string "courseName=Cardiology" `
  --form-string "context=Med school, cardiology block" `
  -F "file=@C:\path\to\notes.pdf;type=application/pdf"
```

(The backtick at the end of each line continues the command on the next line.)

After 10–90 seconds you should get JSON like:

```json
{"objectives":[{"text":"Explain how increased heart rate reduces diastolic filling time.","source_page":1,"confidence":"high"}],"model":"claude-haiku-5-5","usage":{"input_tokens":5321,"output_tokens":812}}
```

If you get `{"error": "..."}` instead, the message says what is wrong. Common ones:

| Message | Fix |
| --- | --- |
| Missing or wrong x-app-secret header | The `-H` value must equal `APP_SECRET` exactly. |
| The server is missing its ANTHROPIC_API_KEY secret | Redo step 4. |
| The server could not sign in to the AI service | The API key is wrong or was deleted. |
| The AI model was not found | Check the spelling of `CLAUDE_MODEL`. |
| The AI service is busy or the spend limit was reached | Wait a minute, or raise the spend limit / add credit. |

## 7. Connect the app

1. Copy `.env.example` to `.env` (in the project folder) and fill it in:

   ```
   EXPO_PUBLIC_SUPABASE_URL=https://<project-id>.supabase.co
   EXPO_PUBLIC_APP_SECRET=the-random-secret
   ```

2. Stop the dev server (Ctrl+C) and start it again with `npx expo start`. The `.env` file is only read at start-up.
3. In the app: open a course → **Notes → Add PDF**.

`.env` is ignored by git, so the secret is not committed.

## Seeing token usage and cost

Every request writes one line to the function's log. In the Supabase dashboard: **Edge Functions → extract-objectives → Logs**, and look for lines containing `"event":"extract-objectives"`:

```json
{"event":"extract-objectives","model":"claude-haiku-5-5","file_bytes":2481930,"estimated_pages":12,"input_tokens":31250,"output_tokens":2140,"stop_reason":"end_turn","duration_ms":21840}
```

Cost of one PDF = `input_tokens × input price + output_tokens × output price`. Prices per million tokens when this was written (check <https://platform.claude.com/docs/en/about-claude/pricing> for current ones):

| Model | Input | Output |
| --- | --- | --- |
| `claude-haiku-5-5` | $0.10 (prompts up to 100K tokens; $0.50 above) | $0.50 ($2.50 above) |
| `claude-sonnet-5-5` | $2.00 | $10.00 |

A page is roughly 1,500–3,000 input tokens. `output_tokens` includes the model's thinking, not only the JSON.

## Comparing Haiku with Sonnet

Switch the model with one command. No redeploy is needed; the next request uses it:

```powershell
npx supabase secrets set CLAUDE_MODEL=claude-sonnet-5-5
```

Upload the same PDF with each model and compare the objectives and the logged tokens. Switch back with `CLAUDE_MODEL=claude-haiku-5-5`.

## Limits

| Limit | Value | Set by |
| --- | --- | --- |
| File size | 20 MB | this app |
| Pages | 100 | this app (the Claude API itself allows 600 pages for these models) |
| Time to answer | about 150 seconds | Supabase: a function must start its reply within 150 s, and may run 150 s in total on the Free plan (400 s on Pro) |
| Memory | 256 MB | Supabase |

Supabase's documentation does not state a maximum upload size for Edge Functions. If a large PDF fails with an error that is not from this list, try a smaller one.

A long handwritten PDF can run into the 150-second limit before it reaches 100 pages. If the app says it took too long, split the PDF into parts.

## After changing the function's code

Deploy again with the command from step 5. Secrets stay as they are.

## Troubleshooting the deploy

- **"Docker is not running"**: make sure `--use-api` is in the command.
- **Bundle too large** (server-side bundling has a 5 MB limit): tell Claude Code; the function can be changed to call the API without the SDK package.
- **401 with a message about JWT or Authorization**: the function was deployed without `--no-verify-jwt`. Deploy again with it.
