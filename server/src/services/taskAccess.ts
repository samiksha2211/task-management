// Who may see and respond to a task.
//
// The DRM office (ADMIN) sees everything. A Branch Officer (OFFICER) sees only
// the tasks assigned to them: as Co-ordinator Officer, as one of the Other
// Officers, or through a group designation they belong to ("All BOs",
// "All Sr.DENs", ...). Within such a task they see only their own responses.
// Every rule here is enforced by the API, not just hidden in the browser.

import type { Prisma } from "@prisma/client";
import { prisma } from "../prisma";

export interface Viewer {
  id: string;
  role: "ADMIN" | "OFFICER" | string;
  designation: string;
}

export const isAdmin = (viewer: Viewer) => viewer.role === "ADMIN";

// Designations that stand for a group of BOs, and who belongs to each.
export const BO_GROUPS: [RegExp, RegExp][] = [
  [/^all (concerned )?bos$/i, /./],
  [/^all sr\.?\s*dens$/i, /^sr\.?\s*den\b/i],
  [/^all sr\.?\s*dstes$/i, /^sr\.?\s*dste\b/i],
];

/** Is this designation a group that `designation` belongs to? */
export function groupIncludes(group: string, designation: string): boolean {
  return BO_GROUPS.some(([name, member]) => name.test(group.trim()) && member.test(designation.trim()));
}

/** What canWorkOnTask needs to know about a task's officers. */
export const taskOfficersInclude = {
  officer: { select: { designation: true } },
  additionalAssignees: { include: { officer: { select: { designation: true } } } },
} satisfies Prisma.TaskInclude;

type TaskOfficers = {
  officerId: string;
  officer: { designation: string };
  additionalAssignees: { officerId: string; officer: { designation: string } }[];
};

/** Named on the task: Co-ordinator Officer or one of the Other Officers. */
export function isAssigned(
  user: { id: string },
  task: { officerId: string; additionalAssignees: { officerId: string }[] }
): boolean {
  return task.officerId === user.id || task.additionalAssignees.some((a) => a.officerId === user.id);
}

export function inAssignedGroup(designation: string, task: Omit<TaskOfficers, "officerId">): boolean {
  const assigned = [task.officer.designation, ...task.additionalAssignees.map((a) => a.officer.designation)];
  return assigned.some((group) => groupIncludes(group, designation));
}

/** DRM always; a BO on tasks assigned to them or to a group they belong to. */
export function canWorkOnTask(user: Viewer, task: TaskOfficers): boolean {
  return isAdmin(user) || isAssigned(user, task) || inAssignedGroup(user.designation, task);
}

/** How the officer is on the task, for the portal. */
export function assignmentRole(user: Viewer, task: TaskOfficers): "Co-ordinator Officer" | "Other Officer" | "Group" | null {
  if (task.officerId === user.id) return "Co-ordinator Officer";
  if (task.additionalAssignees.some((a) => a.officerId === user.id)) return "Other Officer";
  if (inAssignedGroup(user.designation, task)) return "Group";
  return null;
}

/** Accounts for group designations ("All BOs", ...) that this designation belongs to. */
async function groupAccountIds(designation: string): Promise<string[]> {
  const groups = await prisma.user.findMany({
    where: { designation: { startsWith: "all", mode: "insensitive" } },
    select: { id: true, designation: true },
  });
  return groups.filter((g) => groupIncludes(g.designation, designation)).map((g) => g.id);
}

/**
 * Database filter for the tasks a viewer may see. The DRM sees every task;
 * a BO only tasks assigned to them or to one of their groups.
 */
export async function visibleTaskWhere(viewer: Viewer): Promise<Prisma.TaskWhereInput> {
  if (isAdmin(viewer)) return {};
  const ids = [viewer.id, ...(await groupAccountIds(viewer.designation))];
  return {
    OR: [{ officerId: { in: ids } }, { additionalAssignees: { some: { officerId: { in: ids } } } }],
  };
}
