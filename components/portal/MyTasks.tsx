"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FaChevronRight, FaClipboardList, FaExclamationTriangle, FaHourglassHalf, FaCheckCircle, FaSearch } from "react-icons/fa";
import { useRealtime } from "@/lib/realtime";
import { listMyTasks, shortDate, type PortalCounts, type PortalTaskSummary } from "@/lib/portal";
import { StatusPill } from "./StatusPill";

type Filter = "all" | "pending" | "submitted" | "overdue";

const isOverdue = (t: PortalTaskSummary) => t.responseStatus === "Overdue" || t.actionPlanStatus === "Overdue";

const FILTERS: { key: Filter; label: string; icon: React.ReactNode; test: (t: PortalTaskSummary) => boolean }[] = [
  { key: "all", label: "All tasks", icon: <FaClipboardList />, test: () => true },
  { key: "pending", label: "Pending", icon: <FaHourglassHalf />, test: (t) => t.responseStatus === "Pending" },
  { key: "submitted", label: "Submitted", icon: <FaCheckCircle />, test: (t) => t.responseStatus === "Submitted" },
  { key: "overdue", label: "Overdue", icon: <FaExclamationTriangle />, test: isOverdue },
];

/** "My Assigned Tasks": only the tasks assigned to the signed-in officer. */
export default function MyTasks() {
  const [tasks, setTasks] = useState<PortalTaskSummary[]>([]);
  const [counts, setCounts] = useState<PortalCounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await listMyTasks();
      setTasks(data.tasks);
      setCounts(data.counts);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your tasks.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  useRealtime(["task:created", "task:updated", "task:deleted", "task:restored"], () => void load());

  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    const test = FILTERS.find((f) => f.key === filter)!.test;
    return tasks.filter(
      (t) => test(t) && (!term || `${t.taskNumber} ${t.title} ${t.description ?? ""}`.toLowerCase().includes(term))
    );
  }, [tasks, filter, search]);

  const countFor = (key: Filter) =>
    counts ? (key === "all" ? counts.total : counts[key as keyof Omit<PortalCounts, "total">]) : 0;

  return (
    <div className="portal-page">
      <div className="portal-page-head">
        <div>
          <h1>My Assigned Tasks</h1>
          <p className="portal-lede">Tasks allocated to you in the Monday Meeting. Open a task to submit or update your response.</p>
        </div>
      </div>

      <div className="portal-stats" role="group" aria-label="Filter tasks by response status">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            className={`portal-stat is-${f.key} ${filter === f.key ? "is-active" : ""}`}
            aria-pressed={filter === f.key}
            onClick={() => setFilter(f.key)}
          >
            <span className="portal-stat-icon" aria-hidden="true">
              {f.icon}
            </span>
            <span className="portal-stat-value">{loading ? "–" : countFor(f.key)}</span>
            <span className="portal-stat-label">{f.label}</span>
          </button>
        ))}
      </div>

      <section className="portal-card">
        <div className="portal-card-toolbar">
          <h2>{FILTERS.find((f) => f.key === filter)!.label}</h2>
          <label className="portal-search">
            <FaSearch aria-hidden="true" />
            <input
              type="search"
              placeholder="Search by task no. or description"
              aria-label="Search your tasks"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        </div>

        {loading ? (
          <p className="portal-empty">Loading your tasks…</p>
        ) : error ? (
          <p className="portal-empty is-error">{error}</p>
        ) : shown.length === 0 ? (
          <p className="portal-empty">
            {tasks.length === 0 ? "No tasks are assigned to you at the moment." : "No tasks match this filter."}
          </p>
        ) : (
          <table className="portal-table">
            <thead>
              <tr>
                <th scope="col" className="col-sn">S. No.</th>
                <th scope="col">Task description</th>
                <th scope="col">Allocated date</th>
                <th scope="col">Action plan</th>
                <th scope="col">Action plan date</th>
                <th scope="col">Response</th>
                <th scope="col" className="col-open">
                  <span className="sr-only">Open</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((t, i) => (
                <tr key={t.id} className={isOverdue(t) ? "is-overdue" : undefined}>
                  <td className="col-sn" data-label="S. No.">
                    {i + 1}
                  </td>
                  <td className="col-task" data-label="Task">
                    <Link href={`/portal/task?id=${t.id}`} className="portal-task-link">
                      <span className="portal-task-no">Task #{t.taskNumber}</span>
                      <span className="portal-task-title">{t.title}</span>
                    </Link>
                    <span className="portal-task-meta">
                      {t.role}
                      {t.status === "Completed" ? " · Closed by DRM Cell" : ` · Execution TDC ${shortDate(t.executionTdc)}`}
                    </span>
                  </td>
                  <td data-label="Allocated date">{shortDate(t.allocatedOn)}</td>
                  <td data-label="Action plan">
                    <StatusPill status={t.actionPlanStatus} />
                  </td>
                  <td data-label="Action plan date">{shortDate(t.actionPlanDate)}</td>
                  <td data-label="Response">
                    <StatusPill status={t.responseStatus} />
                  </td>
                  <td className="col-open">
                    <Link href={`/portal/task?id=${t.id}`} className="portal-btn is-small">
                      {t.responseStatus === "Submitted" ? "View / Update" : "Respond"}
                      <FaChevronRight aria-hidden="true" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
