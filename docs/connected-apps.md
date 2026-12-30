# Connecting Claude and other apps

OPlanner has an MCP server at `/api/mcp`, so Claude and other AI apps can answer
"what do I have today?" from the planner. It only reads: no tool can add, change
or delete.

## Connect

Settings → **Connected apps** → **Connect** shows the steps and a button that
opens the app. The app then opens OPlanner, which asks whether to allow it. No key or password is copied anywhere.

- **Claude**: opens Claude's form with the name and address filled in.
- **ChatGPT**: copy the address, then [Plugins](https://chatgpt.com/plugins) →
  plus → **Add custom MCP server**. OpenAI offers it on Business, Enterprise and
  Edu plans.

Claude adds the connector first and starts the sign-in only when **Connect** is
pressed on its connectors page. Nothing on our side can skip that.

To disconnect, remove it in OPlanner. The access ends at once.

## Tools

| Tool | Answers |
| --- | --- |
| `get_today` | today's tasks, overdue ones, schedule, lectures to watch, next 7 days, exams in the next 30 |
| `list_tasks` | tasks by date, course or status |
| `get_lectures` | how many were watched, which is next, and the pace to finish before the final |
| `find_free_time` | free windows around the schedule |
| `get_course` | one course: exam, open tasks, grades, past exams, links, notes |

Each course comes with a link that opens it in the app
(`?course=2026/Semester A/Calculus`, see `src/hooks/useCourseLink.ts`).

## How it's kept safe

It's a small OAuth 2.1 server. The rules are in `server/oauth.ts`; the metadata
apps read is in `public/oauth/`, served under `/.well-known/` by `vercel.json`.

- Only the two apps above can ask. Each is identified by the address of its own
  published metadata, and answers go only to its own callback. There's no open
  registration, so nobody can add a look-alike. To support another app, add it to
  `APPS` in `server/oauth.ts` and `src/utility/connectedApps.ts`.
- The student allows it at `/connect`, signed in. The page can't be framed.
- A code lasts a minute, works once, and needs the app's PKCE verifier.
- Access tokens last an hour and are looked up on every request. Refresh tokens
  change on each use; an old one coming back ends the connection. So does 90 days
  without use.
- A connection is one document, `appGrants/{id}`, with hashes only. No Firestore
  rule matches it, so clients can't read or write it.
- **Sign out everywhere** and deleting the account end every connection.
- Every read starts at the account's uid. 500 requests a day per connection.
- Names and notes reach the model as data, with an instruction not to follow
  anything written in them.

"Today" follows the time zone of the browser that allowed the app. After moving to
another one, connect again.

`vite dev` doesn't run `api/`, and the addresses are the production ones, so
connecting works only there.
