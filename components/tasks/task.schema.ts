import * as z from "zod";

export const taskSchema = z.object({
  title: z.string().min(1, "Title is required"),
  description: z.string().optional(),
  dueDate: z.date({ error: (issue) => issue.input === undefined ? "Due date is required" : undefined }),
  assignedTo: z.string().min(1, "Assignee is required"),
  customerId: z.string().optional(),
  vehicleId: z.string().optional(),
  communicationMethod: z.enum(["PHONE", "EMAIL", "FAX", "none"]).optional(),
  priority: z.enum(["HIGH", "MEDIUM", "LOW", "none"]).optional(),
  status: z.enum(["PENDING", "COMPLETED", "CANCELLED"]),
});

