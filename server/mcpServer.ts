// The tools an app sees (api/mcp.ts serves them). They read; the two that
// write are offered only to an app the student lets change the planner.
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  AHEAD_DAYS,
  OVERDUE_DAYS,
  addDays,
  courseView,
  dateRange,
  findCourse,
  freeTimeView,
  instructions,
  lecturesView,
  tasksView,
  todayView,
  type Course,
  type Now,
} from "./mcp.js";
import { SCOPE, WRITE_SCOPE } from "./oauth.js";
import type { planner } from "./planner.js";
import { MAX_AT_ONCE, WRITES_PER_DAY, type Writer } from "./writes.js";

type Planner = ReturnType<typeof planner>;

const answer = (value: object) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });
// For the model to read and correct.
const refuse = (text: string) => ({ content: [{ type: "text" as const, text }], isError: true });

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("YYYY-MM-DD");
const hour = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).describe("24-hour HH:MM");
const course = z.string().min(1).max(200).describe("Course name, or part of it");

const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

// ChatGPT reads what a tool needs from here.
const _meta = { securitySchemes: [{ type: "oauth2", scopes: [SCOPE] }] };

export const makeServer = (data: Planner, now: Now, tz: string, changes: Writer | null): McpServer => {
  const server = new McpServer({ name: "oplanner", title: "OPlanner", version: "1.0.0" }, { instructions: instructions(!!changes) });

  const pick = async (name: string): Promise<Course | { error: string }> =>
    findCourse((await data.tree()).courses, name, (c) => !!c.finalDate && c.finalDate >= now.date);

  server.registerTool(
    "get_today",
    {
      title: "Today's brief",
      description:
        "Everything for a morning brief in one call: today's date, tasks due today, overdue tasks, today's schedule, lectures not watched yet and which one is next, tasks in the next 7 days, and exams in the next 30.",
      inputSchema: z.object({}),
      annotations,
      _meta,
    },
    async () => {
      const [tasks, blocks, { exams }, current] = await Promise.all([
        data.tasksBetween(addDays(now.date, -OVERDUE_DAYS), addDays(now.date, AHEAD_DAYS)),
        data.blocksBetween(now.date, now.date),
        data.tree(),
        data.current(),
      ]);
      return answer(todayView({ tasks, blocks, exams, current }, now, tz));
    }
  );

  server.registerTool(
    "list_tasks",
    {
      title: "List tasks",
      description:
        "Tasks by date, course or status. Without dates: the next 7 days, or every task when a course is given. Lectures are included and marked.",
      inputSchema: z.object({
        from: date.optional(),
        to: date.optional(),
        course: course.optional(),
        status: z.enum(["open", "done"]).optional(),
      }),
      annotations,
      _meta,
    },
    async (i) => {
      const range = dateRange(i, now, 7, i.course ? 3660 : 180);
      if ("error" in range) return refuse(range.error);
      if (!i.course) {
        return answer({ ...range, ...tasksView(await data.tasksBetween(range.from, range.to), i.status) });
      }
      const c = await pick(i.course);
      if ("error" in c) return refuse(c.error);
      const { tasks } = await data.course(c);
      const all = !i.from && !i.to;
      const inRange = tasks.filter((t) => all || (t.dueDate >= range.from && t.dueDate <= range.to));
      return answer({ ...(all ? {} : range), ...tasksView(inRange, i.status) });
    }
  );

  server.registerTool(
    "get_lectures",
    {
      title: "Lecture progress",
      description:
        "How many lectures were watched in each current course, which is next and where it was stopped, and how many a week finish them before the final. Give a course for just that one.",
      inputSchema: z.object({ course: course.optional() }),
      annotations,
      _meta,
    },
    async (i) => {
      if (!i.course) {
        const { courses, tasks } = await data.current();
        return answer({ courses: lecturesView(courses, tasks, now) });
      }
      const c = await pick(i.course);
      if ("error" in c) return refuse(c.error);
      return answer({ courses: lecturesView([c], (await data.course(c)).tasks, now) });
    }
  );

  server.registerTool(
    "find_free_time",
    {
      title: "Find free time",
      description:
        "Free windows between what's on the schedule, and what takes the rest. Without dates: the next 7 days, 08:00 to 22:00.",
      inputSchema: z.object({
        from: date.optional(),
        to: date.optional(),
        dayStart: hour.optional(),
        dayEnd: hour.optional(),
        minMinutes: z.number().int().min(15).max(720).optional().describe("Shortest window worth listing; 30 by default"),
      }),
      annotations,
      _meta,
    },
    async (i) => {
      const range = dateRange(i, now, 6, 31);
      if ("error" in range) return refuse(range.error);
      if (range.to < now.date) return refuse("Those days have passed.");
      const o = { ...range, dayStart: i.dayStart ?? "08:00", dayEnd: i.dayEnd ?? "22:00", minMinutes: i.minMinutes ?? 30 };
      if (o.dayEnd <= o.dayStart) return refuse("`dayEnd` must be after `dayStart`.");
      const [blocks, tasks] = await Promise.all([
        data.blocksBetween(range.from, range.to),
        data.tasksBetween(range.from, range.to),
      ]);
      return answer(freeTimeView(blocks, tasks, o, now));
    }
  );

  server.registerTool(
    "get_course",
    {
      title: "Course details",
      description:
        "One course: its final exam, open tasks, lecture progress, grades and weights, past exams solved, links and notes.",
      inputSchema: z.object({ course }),
      annotations,
      _meta,
    },
    async (i) => {
      const c = await pick(i.course);
      if ("error" in c) return refuse(c.error);
      const { doc, tasks, rows } = await data.course(c);
      return answer(courseView(c, doc, tasks, rows, now));
    }
  );

  if (changes) addWriteTools(server, changes, pick);
  return server;
};

const writes = {
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  _meta: { securitySchemes: [{ type: "oauth2", scopes: [SCOPE, WRITE_SCOPE] }] },
};

const addWriteTools = (server: McpServer, changes: Writer, pick: (name: string) => Promise<Course | { error: string }>) => {
  const save = async (job: Promise<object>) => {
    try {
      const result = await job;
      return "error" in result ? refuse(String(result.error)) : answer(result);
    } catch (err) {
      console.error("MCP: change failed", err instanceof Error ? err.name : "unknown");
      return refuse("OPlanner couldn't confirm the change. Check list_tasks before trying again.");
    }
  };

  server.registerTool(
    "add_task",
    {
      title: "Add a task",
      description: `Adds one task, only when the student asks for it. Without a course it's a reminder; without hours it's for the whole day. Adding the same task twice adds it once. Up to ${WRITES_PER_DAY} changes a day.`,
      inputSchema: z.object({
        name: z.string().min(1).max(1000).describe("Short plain text, in the student's own words and language. No links"),
        date,
        course: course.optional(),
        startTime: hour.optional(),
        endTime: hour.optional(),
      }),
      ...writes,
    },
    async ({ course: wanted, ...task }) => {
      const c = wanted === undefined ? undefined : await pick(wanted);
      if (c && "error" in c) return refuse(c.error);
      return save(changes.addTask({ ...task, course: c }));
    }
  );

  server.registerTool(
    "set_done",
    {
      title: "Mark done or not done",
      description:
        "Marks tasks done, or lectures watched, and back again, only when the student asks for it. If more than one task could be the one they mean, ask first.",
      inputSchema: z.object({
        ids: z.array(z.string().min(1).max(2000)).min(1).max(MAX_AT_ONCE).describe("Task ids, exactly as list_tasks, get_today or get_lectures give them"),
        done: z.boolean().describe("false: not done after all"),
      }),
      ...writes,
    },
    async ({ ids, done }) => save(changes.setDone(ids, done))
  );
};
