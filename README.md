# OPlanner

A semester planner for university students. It keeps courses, assignments,
lectures, grades and exams in one place, on the computer and on the phone.

Free to use at **[oplanner-one.vercel.app](https://oplanner-one.vercel.app/)**.

[![A tour of OPlanner](demo/oplanner-demo.webp)](demo/oplanner-demo.webm)

<sub>[Watch in full quality](demo/oplanner-demo.webm). The data in the video is made up.</sub>

## Features

- **Study assistant.** Ask about the semester or have it plan a week. It only
  suggests changes, and nothing is saved until you approve it. Access is opened
  gradually through a waitlist.
- **Claude and ChatGPT.** Connect either one and ask about your semester from
  there. [More below](#connect-claude-or-chatgpt).
- **Calendar import.** Add the `.ics` file from the university portal, and the
  courses, assignments and lectures are created from it. Importing a newer file
  updates them without duplicates.
- **Lectures.** Which ones were watched, how far behind you are, and the pace
  needed to finish before the exam. It also keeps the minute you stopped at.
- **Grades.** The grade so far, the best one still possible, and the average
  across courses.
- **Reminders.** For anything that isn't coursework. Installed on a phone or a
  computer, OPlanner sends notifications even when it's closed.
- **Semester overview.** Progress, what's due next, a month calendar and a
  countdown to every final.
- **Daily schedule.** Plan the day in blocks next to the tasks due that day.
- **Course page.** Links, formatted notes, assignments and a table of past
  exams solved, question by question.

Sign in with Google, an email and password, or a passkey. Hebrew and English
text both work, including together in one note.

## Connect Claude or ChatGPT

OPlanner has its own [MCP](https://modelcontextprotocol.io) server, so Claude and
ChatGPT can answer from your planner: "What do I have today?", "When am I free
this week?", "How many lectures do I have left in Algorithms?"

<img src="docs/screenshots/connected-apps.webp" width="620" alt="Connected apps in Settings, with the steps for connecting Claude">

1. In OPlanner, open Settings → **Connected apps** and press **Connect**.
2. Follow the steps shown there.
3. Press **Allow** when OPlanner asks.

| Tool | What it answers |
| --- | --- |
| `get_today` | Today's tasks and schedule, what's late, and what's coming up |
| `list_tasks` | Tasks by date, course or status |
| `get_lectures` | Lectures watched, the next one, and the pace to the final |
| `find_free_time` | Free hours around the schedule |
| `get_course` | One course: exam, tasks, grades, links and notes |
| `add_task` | Adds a task or a reminder, only if you allow it |
| `set_done` | Marks tasks done and lectures watched, only if you allow it |

Access is read-only unless you let an app add tasks and mark them done, which you
can undo in Settings. It can never delete anything, and you can disconnect it at any
time. ChatGPT needs a Business, Enterprise or Edu plan.
Setup and security are described in [connected apps](docs/connected-apps.md).

## Screenshots

| Lectures | Grades |
| --- | --- |
| ![The lectures of one course, with the ones watched and the ones behind](docs/screenshots/lectures.webp) | ![The grades of one course](docs/screenshots/grades.webp) |

| Study assistant | Dark mode |
| --- | --- |
| ![The assistant suggesting two study sessions](docs/screenshots/assistant.webp) | ![The semester overview in dark mode](docs/screenshots/dark.webp) |

<p>
  <img src="docs/screenshots/phone-overview.webp" width="160" alt="The overview on a phone">
  <img src="docs/screenshots/phone-reminders.webp" width="160" alt="Reminders on a phone">
  <img src="docs/screenshots/phone-lectures.webp" width="160" alt="Lectures on a phone">
</p>

## Running it locally

You need Node 26 and a [Firebase](https://firebase.google.com/) project with
Authentication and Firestore turned on.

```bash
git clone https://github.com/YossiAbutbul/OPlanner.git
cd OPlanner
npm install
```

Create `.env.local` with the web app's config from the Firebase console:

```
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_ID=
```

Deploy the database rules once, then start the app:

```bash
npx firebase-tools deploy --only firestore --project <your-project-id>
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the development server |
| `npm test` | Runs the tests |
| `npm run lint` | Checks the code style |
| `npm run build` | Builds for production |

The development server runs the app only. The assistant, push notifications,
passkeys and connected apps use the functions in `api/`, which need a Vercel
deployment.

## How it's built

React and TypeScript on Vite, with Firebase for sign-in and data. The server
functions run on Vercel, and a Cloudflare Worker triggers the reminders.

| Folder | Contents |
| --- | --- |
| `src/` | The app |
| `api/`, `server/` | Vercel functions and the code they share |
| `cron/` | The Cloudflare Worker that triggers reminders |
| `docs/` | Setup and security notes |

More detail: [study assistant](docs/agent.md) ·
[push reminders](docs/push-reminders.md) ·
[connected apps](docs/connected-apps.md) ·
[accounts and passkeys](docs/accounts.md)

---

Made by [Yossi Abutbul](https://github.com/YossiAbutbul). [MIT licensed](LICENSE).
