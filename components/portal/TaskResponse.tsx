"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FaArrowLeft, FaCheckCircle, FaInfoCircle, FaLock, FaPaperPlane } from "react-icons/fa";
import { AttachmentList, PendingAttachmentsField } from "@/components/attachments/Attachments";
import WordCount from "@/components/WordCount";
import { EMPTY_PENDING, hasPending, removeAttachment, uploadPending, type PendingAttachments } from "@/lib/attachments";
import { dateTime, getMyTask, saveMyResponse, shortDate, type PortalTaskDetail } from "@/lib/portal";
import { subscribeRealtime } from "@/lib/realtime";
import { WORD_LIMIT, overWordLimit } from "@/lib/wordLimit";
import { StatusPill } from "./StatusPill";

interface Draft {
  actionPlan: string;
  actionPlanDate: string;
  remark: string;
}

const draftOf = (task: PortalTaskDetail | null): Draft => ({
  actionPlan: task?.response?.actionPlan ?? "",
  actionPlanDate: task?.response?.actionPlanDate ?? "",
  remark: task?.response?.remark ?? "",
});

/** One assigned task: read-only details and the officer's own response form. */
export default function TaskResponse({ id }: { id?: string }) {
  const [task, setTask] = useState<PortalTaskDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(draftOf(null));
  const [pending, setPending] = useState<PendingAttachments>(EMPTY_PENDING);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const bannerRef = useRef<HTMLDivElement>(null);

  const load = useCallback(
    async (resetDraft: boolean) => {
      if (!id) return;
      try {
        const data = await getMyTask(id);
        setTask(data);
        if (resetDraft) setDraft(draftOf(data));
        setLoadError(null);
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : "Could not load this task.");
      } finally {
        setLoading(false);
      }
    },
    [id]
  );

  useEffect(() => {
    const t = setTimeout(() => void load(true), 0);
    return () => clearTimeout(t);
  }, [load]);

  // Keep the task details current without touching what the officer is typing.
  useEffect(
    () =>
      subscribeRealtime((ev) => {
        if (ev.event === "task:updated" && ev.data?.id === id) void load(false);
      }),
    [id, load]
  );

  const saved = draftOf(task);
  const dirty =
    draft.actionPlan !== saved.actionPlan ||
    draft.actionPlanDate !== saved.actionPlanDate ||
    draft.remark !== saved.remark ||
    hasPending(pending);

  // Warn before leaving with unsaved text.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const tooLong = overWordLimit(draft.actionPlan) || overWordLimit(draft.remark);
  const hasSavedAttachments = (task?.response?.attachments.length ?? 0) > 0;
  const empty = !draft.actionPlan.trim() && !draft.actionPlanDate && !draft.remark.trim() && !hasPending(pending) && !hasSavedAttachments;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!task) return;
    setFormError(null);
    setConfirmation(null);
    if (empty) {
      setFormError("Please enter an Action Plan, Officer's Remarks or add an attachment.");
      return;
    }
    if (tooLong) {
      setFormError(`Action Plan and Officer's Remarks can each be at most ${WORD_LIMIT} words.`);
      return;
    }
    setSaving(true);
    try {
      const attachments = await uploadPending(pending, "/api/tasks/officer-update/upload");
      const result = await saveMyResponse(task.id, {
        actionPlan: draft.actionPlan.trim() || null,
        actionPlanDate: draft.actionPlanDate || null,
        remark: draft.remark.trim() || null,
        attachments,
      });
      setTask(result.task);
      setDraft(draftOf(result.task));
      setPending(EMPTY_PENDING);
      setConfirmation(
        result.created
          ? "Your response has been submitted to the DRM Cell."
          : "Your response has been updated. The DRM Cell sees the latest version."
      );
      requestAnimationFrame(() => bannerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not save your response.");
    } finally {
      setSaving(false);
    }
  };

  const removeSaved = async (attachmentId: string, name: string) => {
    if (!task || !window.confirm(`Remove "${name}" from your response?`)) return;
    try {
      await removeAttachment(task.id, attachmentId);
      await load(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not remove the attachment.");
    }
  };

  const facts = useMemo(
    () =>
      task
        ? [
            ["Allocated date", shortDate(task.allocatedOn)],
            ["Action plan TDC", shortDate(task.actionPlanTdc)],
            ["Execution TDC", shortDate(task.executionTdc)],
            ["Next Monday meeting", task.status === "Completed" ? "—" : shortDate(task.nextDiscussionDate)],
            ["Co-ordinator Officer", task.coordinatorOfficer],
            ["Other Officers", task.otherOfficers.join(", ") || "—"],
          ]
        : [],
    [task]
  );

  if (!id) return <PageMessage text="No task selected." />;
  if (loading) return <p className="portal-empty">Loading task…</p>;
  if (loadError || !task) return <PageMessage text={loadError ?? "Task not found."} />;

  const readOnly = !task.canRespond;

  return (
    <div className="portal-page is-narrow">
      <Link href="/portal" className="portal-back">
        <FaArrowLeft aria-hidden="true" /> My Assigned Tasks
      </Link>

      {/* A. The task, as allocated by the DRM Cell (read-only) */}
      <section className="portal-card portal-task-head">
        <div className="portal-task-head-top">
          <span className="portal-task-no">Task #{task.taskNumber}</span>
          <div className="portal-pills">
            <StatusPill status={task.status} label={task.status === "Completed" ? "Closed" : `Task ${task.status.toLowerCase()}`} />
            {task.role && <span className="portal-pill is-role">{task.role}</span>}
            {task.reviewCode && <span className="portal-pill is-role">Review: {task.reviewCode}</span>}
          </div>
        </div>
        <h1 className="portal-task-heading">{task.title}</h1>

        <dl className="portal-facts">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>

        {(task.drmRemark || task.drmAttachments.length > 0 || task.taskActionPlan) && (
          <div className="portal-drm-note">
            <h2>From the DRM Cell</h2>
            {task.drmRemark && (
              <p>
                <strong>DRM remarks: </strong>
                {task.drmRemark}
              </p>
            )}
            {task.taskActionPlan && (
              <p>
                <strong>Action plan on record: </strong>
                {task.taskActionPlan}
              </p>
            )}
            {task.drmAttachments.length > 0 && <AttachmentList attachments={task.drmAttachments} compact />}
          </div>
        )}
      </section>

      {confirmation && (
        <div className="portal-banner is-success" role="status" ref={bannerRef}>
          <FaCheckCircle aria-hidden="true" />
          <span>{confirmation}</span>
          <button type="button" className="portal-banner-close" aria-label="Dismiss" onClick={() => setConfirmation(null)}>
            ×
          </button>
        </div>
      )}

      {readOnly && (
        <div className="portal-banner is-info" role="note">
          <FaLock aria-hidden="true" />
          <span>This task has been closed by the DRM Cell. Your submitted response is shown below and can no longer be changed.</span>
        </div>
      )}

      {/* B. The officer's own response */}
      <form className="portal-card portal-form" onSubmit={submit} noValidate>
        <div className="portal-form-head">
          <h2>Task Response</h2>
          <div className="portal-pills">
            <StatusPill status={task.actionPlanStatus} label={`Action plan: ${task.actionPlanStatus}`} />
            <StatusPill status={task.responseStatus} label={`Response: ${task.responseStatus}`} />
          </div>
        </div>
        {task.response ? (
          <p className="portal-form-meta">
            Submitted on <strong>{dateTime(task.response.submittedAt)}</strong>
            {task.response.lastUpdatedAt !== task.response.submittedAt && (
              <>
                {" "}
                · Last updated <strong>{dateTime(task.response.lastUpdatedAt)}</strong>
              </>
            )}
          </p>
        ) : (
          <p className="portal-form-meta">
            <FaInfoCircle aria-hidden="true" /> You have not responded to this task yet.
          </p>
        )}

        <fieldset className="portal-section">
          <legend>
            <span className="portal-step">1</span> Task Description
          </legend>
          <div className="portal-readonly" aria-readonly="true">
            <p className="portal-readonly-title">{task.title}</p>
            {task.description && task.description.trim() !== task.title.trim() && <p>{task.description}</p>}
          </div>
        </fieldset>

        <fieldset className="portal-section" disabled={readOnly || saving}>
          <legend>
            <span className="portal-step">2</span> Action Plan
          </legend>
          <div className="portal-field">
            <label htmlFor="actionPlan">Your action plan for this task</label>
            <textarea
              id="actionPlan"
              rows={6}
              value={draft.actionPlan}
              placeholder="Describe the steps you will take, with milestones where possible."
              aria-describedby="actionPlanCount"
              onChange={(e) => setDraft({ ...draft, actionPlan: e.target.value })}
            />
            <div id="actionPlanCount" className="portal-field-foot">
              <WordCount text={draft.actionPlan} />
            </div>
          </div>
        </fieldset>

        <fieldset className="portal-section" disabled={readOnly || saving}>
          <legend>
            <span className="portal-step">3</span> Action Plan Date
          </legend>
          <div className="portal-field is-short">
            <label htmlFor="actionPlanDate">Target date for your action plan</label>
            <input
              id="actionPlanDate"
              type="date"
              value={draft.actionPlanDate}
              onChange={(e) => setDraft({ ...draft, actionPlanDate: e.target.value })}
            />
            {task.actionPlanTdc && <span className="portal-hint">DRM Cell action plan TDC: {shortDate(task.actionPlanTdc)}</span>}
          </div>
        </fieldset>

        <fieldset className="portal-section" disabled={readOnly || saving}>
          <legend>
            <span className="portal-step">4</span> Officer&apos;s Remarks
          </legend>
          <div className="portal-field">
            <label htmlFor="remark">Progress, constraints or other remarks</label>
            <textarea
              id="remark"
              rows={5}
              value={draft.remark}
              placeholder="Current status, issues needing the DRM's attention, etc."
              aria-describedby="remarkCount"
              onChange={(e) => setDraft({ ...draft, remark: e.target.value })}
            />
            <div id="remarkCount" className="portal-field-foot">
              <WordCount text={draft.remark} />
            </div>
          </div>
        </fieldset>

        <fieldset className="portal-section" disabled={readOnly || saving}>
          <legend>
            <span className="portal-step">5</span> Attachments
          </legend>
          <div className="portal-field">
            {hasSavedAttachments ? (
              <>
                <span className="portal-label">Attached to your response</span>
                <AttachmentList
                  attachments={task.response!.attachments}
                  onRemove={readOnly || saving ? undefined : (a) => void removeSaved(a.id, a.name)}
                />
              </>
            ) : readOnly ? (
              <span className="portal-hint">No attachments.</span>
            ) : null}
            {!readOnly && (
              <>
                <span className="portal-label">{hasSavedAttachments ? "Add more" : "Add documents"}</span>
                <PendingAttachmentsField value={pending} onChange={setPending} />
                <span className="portal-hint">New files are uploaded when you submit.</span>
              </>
            )}
          </div>
        </fieldset>

        {formError && (
          <div className="portal-banner is-error" role="alert">
            {formError}
          </div>
        )}

        {!readOnly && (
          <div className="portal-form-actions">
            <span className="portal-hint">{dirty ? "You have unsaved changes." : task.response ? "No changes since your last update." : ""}</span>
            {dirty && (
              <button
                type="button"
                className="portal-btn is-ghost"
                disabled={saving}
                onClick={() => {
                  setDraft(saved);
                  setPending(EMPTY_PENDING);
                  setFormError(null);
                }}
              >
                Discard changes
              </button>
            )}
            <button type="submit" className="portal-btn is-primary" disabled={saving || !dirty || tooLong}>
              <FaPaperPlane aria-hidden="true" />
              {saving ? "Saving…" : task.response ? "Update Response" : "Submit Response"}
            </button>
          </div>
        )}

        {task.earlierResponses.length > 0 && (
          <details className="portal-history">
            <summary>Your earlier entries on this task ({task.earlierResponses.length})</summary>
            {task.earlierResponses.map((r) => (
              <div key={r.id} className="portal-history-item">
                <span className="portal-hint">Submitted {dateTime(r.submittedAt)}</span>
                {r.actionPlan && (
                  <p>
                    <strong>Action plan: </strong>
                    {r.actionPlan}
                  </p>
                )}
                {r.actionPlanDate && (
                  <p>
                    <strong>Action plan date: </strong>
                    {shortDate(r.actionPlanDate)}
                  </p>
                )}
                {r.remark && (
                  <p>
                    <strong>Remarks: </strong>
                    {r.remark}
                  </p>
                )}
                <AttachmentList attachments={r.attachments} compact />
              </div>
            ))}
          </details>
        )}
      </form>
    </div>
  );
}

function PageMessage({ text }: { text: string }) {
  return (
    <div className="portal-page is-narrow">
      <Link href="/portal" className="portal-back">
        <FaArrowLeft aria-hidden="true" /> My Assigned Tasks
      </Link>
      <div className="portal-card">
        <p className="portal-empty is-error">{text}</p>
      </div>
    </div>
  );
}
