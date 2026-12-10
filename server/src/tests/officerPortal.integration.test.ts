// Other Officers' Portal: individual accounts, first-login password change,
// DRM account management, and strict per-officer task access, tested with
// several officer accounts against a real PostgreSQL database (testServer.ts).

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { addDays, todayISO } from "../services/scheduling/dates";
import { startTestServer, type TestServer } from "./testServer";

let t: TestServer;
const today = todayISO(process.env.MEETING_TIME_ZONE || "Asia/Kolkata");
const SHEET = "https://docs.google.com/spreadsheets/d/portal123";

interface Officer {
  id: string;
  email: string;
  password: string;
  token: string;
}
const officers: Record<"a" | "b" | "c", Officer> = {} as never;
let taskAB: string; // A co-ordinator, B other officer
let taskB: string; // B only
let taskAll: string; // "All BOs": everyone
let taskOld: string; // execution and action plan TDCs already passed

const login = (email: string, password: string) => t.api("POST", "/api/auth/login", { email, password }, "");

async function setUpOfficer(designation: string, email: string, name: string): Promise<Officer> {
  const res = await t.api("PUT", "/api/users/logins", { designation, email, name, department: "Mechanical", generatePassword: true });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.match(res.json.temporaryPassword, /^(?=.*[A-Za-z])(?=.*\d)[A-Za-z0-9]{12}$/);
  assert.equal(res.json.login.status, "AWAITING_FIRST_LOGIN");
  const first = await login(email, res.json.temporaryPassword);
  assert.equal(first.status, 200);
  assert.equal(first.json.user.mustChangePassword, true);
  const password = `Own${designation.replace(/\W/g, "")}Pass1`;
  const changed = await t.api(
    "POST",
    "/api/auth/change-password",
    { currentPassword: res.json.temporaryPassword, newPassword: password },
    first.json.token
  );
  assert.equal(changed.status, 200, JSON.stringify(changed.json));
  return { id: res.json.login.id, email, password, token: changed.json.token };
}

async function createTask(title: string, officerId: string, additional: string[] = [], extra: Record<string, unknown> = {}) {
  const res = await t.api("POST", "/api/tasks", {
    title,
    description: `${title} - details`,
    remarks: `DRM remark for ${title}`,
    date: today,
    dueDate: addDays(today, 20),
    officerId,
    additionalOfficerIds: additional,
    ...extra,
  });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  return res.json.task.id as string;
}

const portalList = async (o: Officer) => {
  const res = await t.api("GET", "/api/portal/tasks", undefined, o.token);
  assert.equal(res.status, 200, JSON.stringify(res.json));
  return res.json as { tasks: { id: string; responseStatus: string; actionPlanStatus: string; role: string }[]; counts: Record<string, number> };
};
const respond = (o: Officer, taskId: string, body: unknown) => t.api("PUT", `/api/portal/tasks/${taskId}/response`, body, o.token);

before(async () => {
  t = await startTestServer();
  officers.a = await setUpOfficer("Sr.DME/C&W", "dme.cw@example.gov.in", "A. Kumar");
  officers.b = await setUpOfficer("Sr.DOM/G", "dom.g@example.gov.in", "B. Sharma");
  officers.c = await setUpOfficer("Sr.DSO", "dso@example.gov.in", "C. Verma");
  const all = (await t.api("POST", "/api/users/ensure-by-designation", { designation: "All BOs" })).json.user.id;
  taskAB = await createTask("Coach maintenance backlog", officers.a.id, [officers.b.id]);
  taskB = await createTask("Freight terminal congestion", officers.b.id);
  taskAll = await createTask("Safety drive for all branches", all);
  taskOld = await createTask("Pending audit paras", officers.a.id, [], {
    date: addDays(today, -40),
    dueDate: addDays(today, -5),
    actionPlanTdc: addDays(today, -10),
  });
});

const uploadedFiles: string[] = [];

after(async () => {
  const { deleteStoredFile } = await import("../lib/storage");
  for (const url of uploadedFiles) await deleteStoredFile(url);
  await t?.close();
});

describe("individual officer accounts", () => {
  test("each officer has their own account, e-mail and name", async () => {
    const logins = (await t.api("GET", "/api/users/logins")).json.logins;
    for (const [designation, name] of [["Sr.DME/C&W", "A. Kumar"], ["Sr.DOM/G", "B. Sharma"], ["Sr.DSO", "C. Verma"]]) {
      const row = logins.find((l: { designation: string }) => l.designation === designation);
      assert.equal(row.name, name);
      assert.equal(row.department, "Mechanical");
      assert.equal(row.status, "ACTIVE", "the temporary password was changed");
      assert.ok(row.lastLoginAt);
    }
    const ids = new Set(Object.values(officers).map((o) => o.id));
    assert.equal(ids.size, 3);
  });

  test("an e-mail cannot be used twice", async () => {
    const dup = await t.api("PUT", "/api/users/logins", { designation: "Sr.DMM", email: "DSO@example.gov.in", generatePassword: true });
    assert.equal(dup.status, 409);
    const edit = await t.api("PUT", `/api/users/${officers.a.id}`, { email: "dom.g@example.gov.in" });
    assert.equal(edit.status, 409);
    assert.equal((await login("dme.cw@example.gov.in", officers.a.password)).status, 200, "A is unchanged");
  });

  test("passwords are stored hashed, never as typed", async () => {
    const row = await t.prisma.user.findUniqueOrThrow({ where: { id: officers.a.id } });
    assert.notEqual(row.password, officers.a.password);
    assert.match(row.password, /^\$2[aby]\$/);
  });

  test("the temporary password must be changed before anything else works", async () => {
    const reset = await t.api("POST", `/api/users/logins/${officers.c.id}/reset-password`);
    assert.equal(reset.status, 200);
    const temp = reset.json.temporaryPassword as string;
    assert.equal((await login(officers.c.email, officers.c.password)).status, 401, "the old password stops working");
    assert.equal((await t.api("GET", "/api/portal/tasks", undefined, officers.c.token)).status, 401, "old sessions end");

    const session = await login(officers.c.email, temp);
    assert.equal(session.json.user.mustChangePassword, true);
    const blocked = await t.api("GET", "/api/portal/tasks", undefined, session.json.token);
    assert.equal(blocked.status, 403);
    assert.equal(blocked.json.code, "PASSWORD_CHANGE_REQUIRED");
    assert.equal((await t.api("GET", "/api/auth/me", undefined, session.json.token)).status, 200);

    const weak = await t.api("POST", "/api/auth/change-password", { currentPassword: temp, newPassword: "short" }, session.json.token);
    assert.equal(weak.status, 400);
    const noDigit = await t.api("POST", "/api/auth/change-password", { currentPassword: temp, newPassword: "onlyletters" }, session.json.token);
    assert.equal(noDigit.status, 400);
    const same = await t.api("POST", "/api/auth/change-password", { currentPassword: temp, newPassword: temp }, session.json.token);
    assert.equal(same.status, 400);

    const changed = await t.api("POST", "/api/auth/change-password", { currentPassword: temp, newPassword: "NewSafe2026" }, session.json.token);
    assert.equal(changed.status, 200);
    assert.equal(changed.json.user.mustChangePassword, false);
    assert.equal((await t.api("GET", "/api/portal/tasks", undefined, session.json.token)).status, 401, "the pre-change session ends");
    officers.c = { ...officers.c, password: "NewSafe2026", token: changed.json.token };
    assert.equal((await t.api("GET", "/api/portal/tasks", undefined, officers.c.token)).status, 200);
  });

  test("forgot password tells the DRM office and reveals nothing", async () => {
    const known = await t.api("POST", "/api/auth/forgot-password", { email: officers.b.email }, "");
    const unknown = await t.api("POST", "/api/auth/forgot-password", { email: "nobody@example.gov.in" }, "");
    assert.equal(known.status, 200);
    assert.deepEqual(known.json, unknown.json, "same answer whether or not the account exists");
    assert.ok(!JSON.stringify(known.json).toLowerCase().includes("token"));
    const row = (await t.api("GET", "/api/users/logins")).json.logins.find((l: { id: string }) => l.id === officers.b.id);
    assert.ok(row.resetRequestedAt, "the DRM office sees the request");
    assert.equal((await login(officers.b.email, officers.b.password)).status, 200, "nothing changed for B yet");
  });

  test("deactivating an account blocks sign-in and ends its sessions; reactivating restores it", async () => {
    const off = await t.api("PATCH", `/api/users/logins/${officers.b.id}/status`, { isActive: false });
    assert.equal(off.status, 200);
    assert.equal(off.json.login.status, "DEACTIVATED");
    const denied = await login(officers.b.email, officers.b.password);
    assert.equal(denied.status, 403);
    assert.equal(denied.json.code, "ACCOUNT_INACTIVE");
    assert.equal((await t.api("GET", "/api/portal/tasks", undefined, officers.b.token)).status, 401);

    assert.equal((await t.api("PATCH", `/api/users/logins/${officers.b.id}/status`, { isActive: true })).status, 200);
    const back = await login(officers.b.email, officers.b.password);
    assert.equal(back.status, 200);
    officers.b.token = back.json.token;
    // Tasks and responses were kept while the account was off.
    assert.equal((await portalList(officers.b)).tasks.length, 3);
  });

  test("only the DRM office manages accounts", async () => {
    const o = officers.a.token;
    assert.equal((await t.api("GET", "/api/users/logins", undefined, o)).status, 403);
    assert.equal((await t.api("POST", `/api/users/logins/${officers.b.id}/reset-password`, undefined, o)).status, 403);
    assert.equal((await t.api("PATCH", `/api/users/logins/${officers.b.id}/status`, { isActive: false }, o)).status, 403);
    assert.equal((await t.api("POST", `/api/users/logins/${t.adminId}/reset-password`)).status, 404, "not for the DRM's own account");
  });
});

describe("each officer sees only their own tasks", () => {
  test("the portal lists exactly the tasks assigned to each officer", async () => {
    const ids = async (o: Officer) => (await portalList(o)).tasks.map((x) => x.id).sort();
    assert.deepEqual(await ids(officers.a), [taskAB, taskAll, taskOld].sort());
    assert.deepEqual(await ids(officers.b), [taskAB, taskB, taskAll].sort());
    assert.deepEqual(await ids(officers.c), [taskAll]);
    const roles = Object.fromEntries((await portalList(officers.b)).tasks.map((x) => [x.id, x.role]));
    assert.equal(roles[taskAB], "Other Officer");
    assert.equal(roles[taskB], "Co-ordinator Officer");
    assert.equal(roles[taskAll], "Group");
  });

  test("another officer's task cannot be opened or answered, even by id", async () => {
    for (const url of [`/api/portal/tasks/${taskB}`, `/api/tasks/${taskB}`]) {
      assert.equal((await t.api("GET", url, undefined, officers.a.token)).status, 404, url);
      assert.equal((await t.api("GET", url, undefined, officers.c.token)).status, 404, url);
    }
    assert.equal((await respond(officers.c, taskB, { remark: "Not mine" })).status, 404);
    assert.equal((await t.api("POST", `/api/tasks/${taskB}/officer-updates`, { remark: "Not mine" }, officers.c.token)).status, 403);
    assert.equal(await t.prisma.taskOfficerUpdate.count({ where: { taskId: taskB } }), 0);
  });

  test("the DRM office uses the DRM dashboard, not the portal", async () => {
    assert.equal((await t.api("GET", "/api/portal/tasks")).status, 403);
  });
});

describe("submitting a response", () => {
  let firstSubmittedAt: string;

  test("an officer submits, and reopening shows what they submitted", async () => {
    const upload = new FormData();
    upload.append("file", new Blob([Buffer.from("%PDF-1.4 test")], { type: "application/pdf" }), "inspection.pdf");
    const file = await t.upload("/api/tasks/officer-update/upload", upload, officers.a.token);
    assert.equal(file.status, 200, JSON.stringify(file.json));
    uploadedFiles.push(file.json.attachmentUrl);

    const res = await respond(officers.a, taskAB, {
      actionPlan: "Clear backlog in two phases",
      actionPlanDate: addDays(today, 14),
      remark: "Phase 1 started",
      attachments: [
        { kind: "FILE", url: file.json.attachmentUrl, name: "inspection.pdf", mimeType: "application/pdf" },
        { kind: "LINK", url: SHEET, name: "Tracker" },
      ],
    });
    assert.equal(res.status, 201, JSON.stringify(res.json));
    assert.equal(res.json.created, true);
    const r = res.json.task.response;
    assert.equal(r.actionPlan, "Clear backlog in two phases");
    assert.equal(r.actionPlanDate, addDays(today, 14));
    assert.equal(r.attachments.length, 2);
    firstSubmittedAt = r.submittedAt;

    const reopened = await t.api("GET", `/api/portal/tasks/${taskAB}`, undefined, officers.a.token);
    assert.equal(reopened.json.task.response.remark, "Phase 1 started");
    assert.equal(reopened.json.task.actionPlanStatus, "Submitted");
    assert.equal(reopened.json.task.responseStatus, "Submitted");
    assert.equal(reopened.json.task.drmRemark, "DRM remark for Coach maintenance backlog");
    assert.equal(reopened.json.task.description, "Coach maintenance backlog - details");
  });

  test("updating keeps one response: same entry, same submission date, new last-updated date", async () => {
    await new Promise((r) => setTimeout(r, 20));
    const res = await respond(officers.a, taskAB, { actionPlan: "Clear backlog in three phases", actionPlanDate: addDays(today, 21), remark: "Phase 1 done" });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.equal(res.json.created, false);
    const r = res.json.task.response;
    assert.equal(r.submittedAt, firstSubmittedAt);
    assert.ok(r.lastUpdatedAt > firstSubmittedAt);
    assert.equal(r.attachments.length, 2, "attachments are kept");
    assert.equal(await t.prisma.taskOfficerUpdate.count({ where: { taskId: taskAB, officerId: officers.a.id } }), 1);
  });

  test("a co-officer on the same task never sees the other's response", async () => {
    assert.equal((await respond(officers.b, taskAB, { remark: "Rakes arranged" })).status, 201);
    const b = (await t.api("GET", `/api/portal/tasks/${taskAB}`, undefined, officers.b.token)).json;
    assert.equal(b.task.response.remark, "Rakes arranged");
    assert.equal(b.task.response.actionPlan, null);
    assert.equal(b.task.actionPlanStatus, "Pending");
    const text = JSON.stringify(b);
    for (const secret of ["three phases", "Phase 1 done", SHEET, "inspection.pdf"]) assert.ok(!text.includes(secret), secret);
    // Nor through the older task endpoint.
    assert.ok(!JSON.stringify((await t.api("GET", `/api/tasks/${taskAB}`, undefined, officers.b.token)).json).includes("three phases"));
  });

  test("the DRM dashboard shows every officer's response with attachments", async () => {
    const task = (await t.api("GET", `/api/tasks/${taskAB}`)).json.task;
    const byOfficer = Object.fromEntries(task.officerUpdates.map((u: { officer: { id: string } }) => [u.officer.id, u]));
    assert.equal(byOfficer[officers.a.id].actionPlan, "Clear backlog in three phases");
    assert.equal(byOfficer[officers.a.id].attachments.length, 2);
    assert.equal(byOfficer[officers.b.id].remark, "Rakes arranged");
  });

  test("an officer cannot change or remove another officer's submission", async () => {
    const aEntry = await t.prisma.taskOfficerUpdate.findFirstOrThrow({ where: { taskId: taskAB, officerId: officers.a.id }, include: { attachments: true } });
    const b = officers.b.token;
    assert.equal((await t.api("PUT", `/api/tasks/${taskAB}/officer-updates/${aEntry.id}`, { remark: "Changed" }, b)).status, 403);
    assert.equal((await t.api("DELETE", `/api/tasks/${taskAB}/officer-updates/${aEntry.id}`, undefined, b)).status, 403);
    assert.equal((await t.api("DELETE", `/api/tasks/${taskAB}/attachments/${aEntry.attachments[0].id}`, undefined, b)).status, 403);
    assert.equal((await t.api("PUT", `/api/tasks/${taskAB}`, { remarks: "Changed", title: "Changed" }, b)).status, 403);
    const kept = await t.prisma.taskOfficerUpdate.findUniqueOrThrow({ where: { id: aEntry.id }, include: { attachments: true } });
    assert.equal(kept.remark, "Phase 1 done");
    assert.equal(kept.attachments.length, 2);
    assert.equal((await t.prisma.task.findUniqueOrThrow({ where: { id: taskAB } })).remarks, "DRM remark for Coach maintenance backlog");
  });

  test("an officer can remove an attachment from their own response", async () => {
    const entry = await t.prisma.taskOfficerUpdate.findFirstOrThrow({ where: { taskId: taskAB, officerId: officers.a.id }, include: { attachments: true } });
    const link = entry.attachments.find((x) => x.kind === "LINK")!;
    assert.equal((await t.api("DELETE", `/api/tasks/${taskAB}/attachments/${link.id}`, undefined, officers.a.token)).status, 200);
    const after = (await t.api("GET", `/api/portal/tasks/${taskAB}`, undefined, officers.a.token)).json.task.response;
    assert.equal(after.attachments.length, 1);
  });

  test("empty responses and over-long text are refused", async () => {
    assert.equal((await respond(officers.c, taskAll, { actionPlan: " ", remark: "" })).status, 400);
    const long = Array.from({ length: 301 }, (_, i) => `w${i}`).join(" ");
    assert.equal((await respond(officers.c, taskAll, { actionPlan: long })).status, 400);
  });

  test("pending, submitted and overdue indicators", async () => {
    const a = await portalList(officers.a);
    const old = a.tasks.find((x) => x.id === taskOld)!;
    assert.equal(old.responseStatus, "Overdue", "execution TDC has passed with no response");
    assert.equal(old.actionPlanStatus, "Overdue", "action plan TDC has passed");
    assert.equal(a.tasks.find((x) => x.id === taskAll)!.responseStatus, "Pending");
    assert.equal(a.tasks.find((x) => x.id === taskAB)!.responseStatus, "Submitted");
    assert.deepEqual(a.counts, { total: 3, pending: 1, submitted: 1, overdue: 1 });
  });

  test("once the DRM marks a task Completed, officers can no longer change their response", async () => {
    assert.equal((await t.api("PATCH", `/api/tasks/${taskAB}/status`, { status: "Completed" })).status, 200);
    const res = await respond(officers.a, taskAB, { remark: "Late change" });
    assert.equal(res.status, 409);
    const detail = (await t.api("GET", `/api/portal/tasks/${taskAB}`, undefined, officers.a.token)).json.task;
    assert.equal(detail.canRespond, false);
    assert.equal(detail.response.remark, "Phase 1 done", "the submitted response is still shown");
    assert.equal((await t.api("PATCH", `/api/tasks/${taskAB}/status`, { status: "Pending" })).status, 200);
    assert.equal((await respond(officers.a, taskAB, { remark: "Phase 2 started" })).status, 200);
  });
});
