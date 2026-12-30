# Connecting Claude and other apps

OPlanner has an MCP server at `/api/mcp`, so Claude and other AI apps can answer
"what do I have today?" from the planner. An app only reads, unless the student lets
it add tasks and mark them done.

## Connect

Settings → **Connected apps** → **Connect** shows the steps and a button that
opens the app. The app then opens OPlanner, which asks whether to allow it. No key or password is copied anywhere.

- **Claude**: opens Claude's form with the name and address filled in.
- **ChatGPT**: copy the address, then [Plugins](https://chatgpt.com/plugins) →
  plus → **Add custom MCP server**. OpenAI offers it on Business, Enterprise and
  Edu plans.

Claude adds the connector first and starts the sign-in only when **Connect** is
pressed on its connectors page. Nothing on our side can skip that.

To let it add tasks, turn on **Let it add tasks too** when allowing it, or **Can add
tasks** later in Settings. It starts off, and is off again after reconnecting. An app
may need a new chat to notice.

To disconnect, remove it in OPlanner. The access ends at once.

## Tools

| Tool | Answers |
| --- | --- |
| `get_today` | today's tasks, overdue ones, schedule, lectures to watch, next 7 days, exams in the next 30 |
| `list_tasks` | tasks by date, course or status |
| `get_lectures` | how many were watched, which is next, and the pace to finish before the final |
| `find_free_time` | free windows around the schedule |
| `get_course` | one course: exam, open tasks, grades, past exams, links, notes |

Only when the student allows changes:

| Tool | Does |
| --- | --- |
| `add_task` | adds one task to a course, or a reminder |
| `set_done` | marks up to 20 tasks done or lectures watched, or back again |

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

### Changes

An app can be talked into something by text it read elsewhere: an email, a page, a
shared file. The model is told to ignore that, but it isn't a guarantee, so the limits
are in `server/writes.ts`:

- Only the student grants `planner:write`, whatever scope the app asks for. It's checked
  again in the transaction that saves, so turning it off stops the next change.
- Nothing deletes, renames, moves, or touches grades, notes or exam dates.
- 50 changes a day for the whole account, over all apps and connections.
- A task's name is one line of plain text, without links or invisible characters. Its
  date is from today to two years ahead.
- The same name, date and hour in the same course is added once.
- Several tasks change together or not at all.
- **Recent changes** in Settings lists each change and undoes it for a week, except on
  tasks the student has edited since. The list is in `appChanges/{uid}`, which clients
  can't read or write. The tasks themselves don't say where they came from.

The server notes what changed on `users/{uid}`, and open copies of OPlanner reload it.

"Today" follows the time zone of the browser that allowed the app. After moving to
another one, connect again.

`vite dev` doesn't run `api/`, and the addresses are the production ones, so
connecting works only there.
