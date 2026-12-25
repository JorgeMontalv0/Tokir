import { db, logger } from "./infra";

export interface Task {
  id: number;
  title: string;
  done: boolean;
  ownerId: number;
  dueAt?: string;
}

export async function getTask(id: number) {
  const task = await db.tasks.find(id).catch((cause) => {
    throw new Error("TaskNotFound", { cause });
  });
  if (!task) throw new Error("TaskNotFound");
  return task;
}

export async function listTasks(ownerId: number, onlyOpen: boolean) {
  const tasks = await db.tasks.findMany({ ownerId });
  return onlyOpen ? tasks.filter((task) => !task.done) : tasks;
}

export async function createTask(ownerId: number, title: string, dueAt?: string) {
  if (!title.trim()) throw new Error("EmptyTitle");
  const task = await db.tasks.insert({ ownerId, title, dueAt, done: false });
  logger.info(`Created task ${task.id}`);
  return task;
}

export async function completeTask(id: number, ownerId: number) {
  const task = await getTask(id);
  if (task.ownerId !== ownerId) throw new Error("Forbidden");
  return db.tasks.update(id, { done: true });
}
