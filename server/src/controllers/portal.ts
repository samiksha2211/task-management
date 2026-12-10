// Other Officers' Portal: a Branch Officer's own tasks and own response.
//
// Every query here starts from visibleTaskWhere / canWorkOnTask, so an
// officer can only ever reach tasks assigned to them (or to their group), and
// only their own Action Plan, remarks and attachments are loaded at all.

import type { Prisma, TaskAttachment, TaskOfficerUpdate } from "@prisma/client";
import type { Response } from "express";
import { z } from "zod";
import { param } from "../lib/http";
import { serializeAttachment, todayUTCStart, type TaskStatusLabel, isOverdue } from "../lib/serialize";
import { broadcast } from "../lib/sse";
import { validate } from "../lib/validate";
import { withinWordLimit, wordLimitMessage } from "../lib/wordLimit";
import type { AuthRequest, AuthUser } from "../middleware/auth";
import { prisma } from "../prisma";
import { attachmentInputSchema, createAttachments } from "../services/attachments";
import { fromISODateOrNull, isISODate } from "../services/scheduling/dates";
import { today, toSchedulable } from "../services/scheduling/repository";
import { nextDueDate, reviewCode } from "../services/scheduling/rules";
import { assignmentRole, canWorkOnTask, visibleTaskWhere } from "../services/taskAccess";
import { CLOSED_MESSAGE } from "./tasks";

type Status = "Pending" | "Submitted" | "Overdue";

/** The task with only this officer's own entries and their attachments. */
function portalInclude(officerId: string) {
  return {
    officer: { select: { id: true, designation: true } },
    additionalAssignees: { include: { officer: { select: { id: true, designation: true } } } },
    officerUpdates: {
      where: { officerId },
      orderBy: { updatedAt: "desc" as const },
      include: { attachments: { orderBy: { createdAt: "asc" as const } } },
    },
    // DRM attachments only (officerUpdateId null).
    attachments: { where: { officerUpdateId: null }, orderBy: { createdAt: "asc" as const } },
  } satisfies Prisma.TaskInclude;
}

type PortalTask = Prisma.TaskGetPayload<{ include: ReturnType<typeof portalInclude> }>;
type OwnEntry = TaskOfficerUpdate & { attachments: TaskAttachment[] };

function taskStatus(task: PortalTask): TaskStatusLabel {
  if (task.status === "COMPLETED") return "Completed";
  if (task.status === "RUNNING") return "Running";
  return isOverdue(task.dueDate) ? "Overdue" : "Pending";
}

const hasContent = (e: OwnEntry) => Boolean(e.actionPlan?.trim() || e.actionPlanDate || e.remark?.trim() || e.attachments.length);
const iso = (d: Date | null) => (d ? d.toISOString() : null);
const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** The officer's current response: their most recently updated entry with something in it. */
function currentEntry(task: PortalTask): OwnEntry | null {
  return task.officerUpdates.find(hasContent) ?? null;
}

function statuses(task: PortalTask, entry: OwnEntry | null) {
  const status = taskStatus(task);
  const open = status !== "Completed";
  const tdcPassed = task.actionPlanTdc ? task.actionPlanTdc < todayUTCStart() : false;
  const actionPlanStatus: Status = entry?.actionPlan?.trim() ? "Submitted" : open && tdcPassed ? "Overdue" : "Pending";
  const responseStatus: Status = entry ? "Submitted" : status === "Overdue" ? "Overdue" : "Pending";
  return { status, actionPlanStatus, responseStatus };
}

function summary(task: PortalTask, viewer: AuthUser) {
  const entry = currentEntry(task);
  return {
    id: task.id,
    taskNumber: task.taskNumber,
    title: task.title,
    description: task.description,
    allocatedOn: task.date.toISOString(),
    executionTdc: task.dueDate.toISOString(),
    actionPlanTdc: iso(task.actionPlanTdc),
    role: assignmentRole(viewer, task),
    reviewCode: reviewCode(toSchedulable(task)),
    nextDiscussionDate: nextDueDate(toSchedulable(task), today()),
    ...statuses(task, entry),
    actionPlanDate: isoDate(entry?.actionPlanDate ?? null),
    submittedAt: iso(entry?.createdAt ?? null),
    lastUpdatedAt: iso(entry?.updatedAt ?? null),
  };
}

function entryOut(e: OwnEntry) {
  return {
    id: e.id,
    actionPlan: e.actionPlan,
    actionPlanDate: isoDate(e.actionPlanDate),
    remark: e.remark,
    attachments: e.attachments.map(serializeAttachment),
    submittedAt: e.createdAt.toISOString(),
    lastUpdatedAt: e.updatedAt.toISOString(),
  };
}

function detail(task: PortalTask, viewer: AuthUser) {
  const entry = currentEntry(task);
  return {
    ...summary(task, viewer),
    coordinatorOfficer: task.officer.designation,
    otherOfficers: task.additionalAssignees.map((a) => a.officer.designation),
    taskActionPlan: task.actionPlan,
    drmRemark: task.remarks,
    drmAttachments: task.attachments.map(serializeAttachment),
    canRespond: taskStatus(task) !== "Completed",
    response: entry ? entryOut(entry) : null,
    /** Older entries of this officer's (from before the portal kept one response per task). */
    earlierResponses: task.officerUpdates.filter((e) => e !== entry && hasContent(e)).map(entryOut),
  };
}

/** The task if this officer may work on it; otherwise null (answered as 404). */
async function ownTask(taskId: string, viewer: AuthUser): Promise<PortalTask | null> {
  const task = await prisma.task.findFirst({ where: { id: taskId, deletedAt: null }, include: portalInclude(viewer.id) });
  if (!task || !canWorkOnTask(viewer, task)) return null;
  return task;
}

const NOT_FOUND = { error: "Task not found or not assigned to you." };

export async function listMyTasks(req: AuthRequest, res: Response): Promise<void> {
  const viewer = req.user!;
  const tasks = await prisma.task.findMany({
    where: { AND: [{ deletedAt: null }, await visibleTaskWhere(viewer)] },
    include: portalInclude(viewer.id),
    orderBy: [{ date: "desc" }, { taskNumber: "desc" }],
  });
  const rows = tasks.map((t) => summary(t, viewer));
  const count = (pred: (r: (typeof rows)[number]) => boolean) => rows.filter(pred).length;
  res.json({
    tasks: rows,
    counts: {
      total: rows.length,
      pending: count((r) => r.responseStatus === "Pending"),
      submitted: count((r) => r.responseStatus === "Submitted"),
      overdue: count((r) => r.responseStatus === "Overdue" || r.actionPlanStatus === "Overdue"),
    },
  });
}

export async function getMyTask(req: AuthRequest, res: Response): Promise<void> {
  const task = await ownTask(param(req, "id"), req.user!);
  if (!task) {
    res.status(404).json(NOT_FOUND);
    return;
  }
  res.json({ task: detail(task, req.user!) });
}

const responseSchema = z.object({
  actionPlan: z
    .string()
    .trim()
    .refine((v) => withinWordLimit(v), wordLimitMessage("Action Plan"))
    .nullable()
    .optional(),
  actionPlanDate: z.string().refine(isISODate, "must be a date (YYYY-MM-DD)").nullable().optional(),
  remark: z
    .string()
    .trim()
    .refine((v) => withinWordLimit(v), wordLimitMessage("Officer's Remarks"))
    .nullable()
    .optional(),
  // New attachments: files uploaded first through /api/tasks/officer-update/upload.
  attachments: z.array(attachmentInputSchema).max(20).optional(),
});

/**
 * Submit or update the officer's own response. The first submission creates
 * their entry; later ones update that same entry (no duplicates), keeping its
 * submission date and setting its last-updated date.
 */
export async function saveMyResponse(req: AuthRequest, res: Response): Promise<void> {
  const viewer = req.user!;
  const body = validate(responseSchema, req.body);
  // FILE attachments are checked to be this application's own uploads by the schema.
  const attachments = body.attachments ?? [];

  const task = await ownTask(param(req, "id"), viewer);
  if (!task) {
    res.status(404).json(NOT_FOUND);
    return;
  }
  if (taskStatus(task) === "Completed") {
    res.status(409).json({ error: CLOSED_MESSAGE });
    return;
  }

  const existing = currentEntry(task) ?? task.officerUpdates[0] ?? null;
  const fields = {
    actionPlan: body.actionPlan?.trim() || null,
    actionPlanDate: fromISODateOrNull(body.actionPlanDate ?? null),
    remark: body.remark?.trim() || null,
  };
  const keepsAttachments = (existing?.attachments.length ?? 0) > 0;
  if (!fields.actionPlan && !fields.actionPlanDate && !fields.remark && attachments.length === 0 && !keepsAttachments) {
    res.status(400).json({ error: "Please enter an Action Plan, Officer's Remarks or an attachment." });
    return;
  }

  await prisma.$transaction(async (tx) => {
    const entry = existing
      ? await tx.taskOfficerUpdate.update({ where: { id: existing.id }, data: fields })
      : await tx.taskOfficerUpdate.create({ data: { ...fields, taskId: task.id, officerId: viewer.id } });
    await createAttachments(tx, { taskId: task.id, officerUpdateId: entry.id, userId: viewer.id, inputs: attachments });
    // Adding only files must still count as an update.
    if (existing && attachments.length) await tx.taskOfficerUpdate.update({ where: { id: entry.id }, data: { updatedAt: new Date() } });
  });

  const saved = (await ownTask(task.id, viewer))!;
  res.status(existing ? 200 : 201).json({ task: detail(saved, viewer), created: !existing });
  broadcast("task:updated", { id: task.id });
}
