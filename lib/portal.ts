// Other Officers' Portal: the signed-in officer's own tasks and response.

import { apiFetch, type ApiAttachment, type ApiUser } from "./api";
import { departmentOf } from "./departments";

export type IndicatorStatus = "Pending" | "Submitted" | "Overdue";
export type TaskStatusLabel = "Pending" | "Running" | "Completed" | "Overdue";

export interface PortalTaskSummary {
  id: string;
  taskNumber: number;
  title: string;
  description: string | null;
  allocatedOn: string;
  executionTdc: string;
  actionPlanTdc: string | null;
  role: "Co-ordinator Officer" | "Other Officer" | "Group" | null;
  reviewCode: string | null;
  nextDiscussionDate: string | null;
  status: TaskStatusLabel;
  actionPlanStatus: IndicatorStatus;
  responseStatus: IndicatorStatus;
  actionPlanDate: string | null;
  submittedAt: string | null;
  lastUpdatedAt: string | null;
}

export interface PortalResponse {
  id: string;
  actionPlan: string | null;
  actionPlanDate: string | null;
  remark: string | null;
  attachments: ApiAttachment[];
  submittedAt: string;
  lastUpdatedAt: string;
}

export interface PortalTaskDetail extends PortalTaskSummary {
  coordinatorOfficer: string;
  otherOfficers: string[];
  taskActionPlan: string | null;
  drmRemark: string | null;
  drmAttachments: ApiAttachment[];
  canRespond: boolean;
  response: PortalResponse | null;
  earlierResponses: PortalResponse[];
}

export interface PortalCounts {
  total: number;
  pending: number;
  submitted: number;
  overdue: number;
}

export function listMyTasks() {
  return apiFetch<{ tasks: PortalTaskSummary[]; counts: PortalCounts }>("/api/portal/tasks");
}

export async function getMyTask(id: string) {
  return (await apiFetch<{ task: PortalTaskDetail }>(`/api/portal/tasks/${encodeURIComponent(id)}`)).task;
}

export async function saveMyResponse(
  id: string,
  body: {
    actionPlan: string | null;
    actionPlanDate: string | null;
    remark: string | null;
    attachments: unknown[];
  }
) {
  return apiFetch<{ task: PortalTaskDetail; created: boolean }>(`/api/portal/tasks/${encodeURIComponent(id)}/response`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

/** The officer's department: as set by the DRM office, else from the designation. */
export function officerDepartment(user: Pick<ApiUser, "department" | "designation"> | null): string | null {
  if (!user) return null;
  return user.department?.trim() || departmentOf(user.designation) || null;
}

/** The officer's name, when the DRM office recorded one (accounts default to the designation). */
export function officerName(user: Pick<ApiUser, "name" | "designation"> | null): string | null {
  const name = user?.name?.trim();
  return name && name !== user?.designation ? name : null;
}

export function initials(user: Pick<ApiUser, "name" | "designation"> | null): string {
  const source = officerName(user) ?? user?.designation ?? "?";
  // Honorifics (Shri, Smt., Dr., ...) are not part of the initials.
  const words = source
    .replace(/[^A-Za-z ]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !/^(shri|sri|smt|kum|km|ms|mr|mrs|dr)$/i.test(w));
  if (words.length === 0) return source.slice(0, 2).toUpperCase();
  return (words.length > 1 ? words[0][0] + words[words.length - 1][0] : words[0].slice(0, 2)).toUpperCase();
}

export function shortDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}
