import { z } from "zod";

export const taskInput = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(4000),
  due_date: z.iso.date().nullable(),
});
export type TaskInput = z.infer<typeof taskInput>;
export type DashboardTask = TaskInput & { completed_at: string | null };
export type SuggestedTaskGroup = {
  title: string;
  items: { id: string; title: string; href: string; date?: string; urgent?: boolean }[];
};
