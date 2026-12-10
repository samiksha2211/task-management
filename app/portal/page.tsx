import AuthGuard from "@/components/AuthGuard";
import MyTasks from "@/components/portal/MyTasks";
import PortalShell from "@/components/portal/PortalShell";
import "./portal.css";

export const metadata = { title: "My Assigned Tasks · Other Officers' Portal" };

export default function PortalPage() {
  return (
    <AuthGuard roles={["OFFICER"]}>
      <PortalShell>
        <MyTasks />
      </PortalShell>
    </AuthGuard>
  );
}
