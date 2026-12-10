import AuthGuard from "@/components/AuthGuard";
import PortalShell from "@/components/portal/PortalShell";
import TaskResponse from "@/components/portal/TaskResponse";
import "../portal.css";

export const metadata = { title: "Task Response · Other Officers' Portal" };

export default async function PortalTaskPage({ searchParams }: { searchParams: Promise<{ id?: string | string[] }> }) {
  const params = await searchParams;
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  return (
    <AuthGuard roles={["OFFICER"]}>
      <PortalShell>
        {/* key: opening another task starts with that task's saved response */}
        <TaskResponse key={id} id={id} />
      </PortalShell>
    </AuthGuard>
  );
}
