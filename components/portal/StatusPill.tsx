import { FaCheckCircle, FaExclamationCircle, FaClock, FaLock, FaSpinner } from "react-icons/fa";

const ICONS: Record<string, React.ReactNode> = {
  Submitted: <FaCheckCircle />,
  Completed: <FaLock />,
  Overdue: <FaExclamationCircle />,
  Pending: <FaClock />,
  Running: <FaSpinner />,
};

/** Pending / Submitted / Overdue (and task statuses) as a coloured label with an icon. */
export function StatusPill({ status, label }: { status: string; label?: string }) {
  return (
    <span className={`portal-pill is-${status.toLowerCase()}`}>
      <span aria-hidden="true">{ICONS[status] ?? null}</span>
      {label ?? status}
    </span>
  );
}
