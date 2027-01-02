import { Router } from "express";
import { z } from "zod";
import { Task } from "../models/Task.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

const createTaskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).optional().default(""),
  status: z.enum(["todo", "in_progress", "done"]).optional().default("todo"),
  priority: z.enum(["low", "medium", "high"]).optional().default("medium"),
  tags: z.array(z.string().trim()).optional().default([]),
});

const updateTaskSchema = createTaskSchema.partial();

router.get("/", async (req, res, next) => {
  try {
    const filter = { ownerId: req.userId };
    if (typeof req.query.status === "string" && ["todo", "in_progress", "done"].includes(req.query.status)) {
      filter.status = req.query.status;
    }
    if (typeof req.query.priority === "string" && ["low", "medium", "high"].includes(req.query.priority)) {
      filter.priority = req.query.priority;
    }
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (q) {
      filter.$or = [
        { title: { $regex: q, $options: "i" } },
        { description: { $regex: q, $options: "i" } },
      ];
    }
    const tasks = await Task.find(filter).sort({ updatedAt: -1 });
    return res.json({ items: tasks });
  } catch (err) {
    return next(err);
  }
});

router.post("/", async (req, res, next) => {
  try {
    const parsed = createTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid task payload", details: parsed.error.flatten() });
    }
    const task = await Task.create({ ...parsed.data, ownerId: req.userId });
    return res.status(201).json(task);
  } catch (err) {
    return next(err);
  }
});

router.patch("/:id", async (req, res, next) => {
  try {
    const parsed = updateTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid task update", details: parsed.error.flatten() });
    }
    const task = await Task.findOneAndUpdate(
      { _id: req.params.id, ownerId: req.userId },
      { $set: parsed.data },
      { new: true }
    );
    if (!task) {
      return res.status(404).json({ error: "Task not found" });
    }
    return res.json(task);
  } catch (err) {
    return next(err);
  }
});

router.delete("/:id", async (req, res, next) => {
  try {
    const deleted = await Task.findOneAndDelete({ _id: req.params.id, ownerId: req.userId });
    if (!deleted) {
      return res.status(404).json({ error: "Task not found" });
    }
    return res.status(204).send();
  } catch (err) {
    return next(err);
  }
});

export default router;
