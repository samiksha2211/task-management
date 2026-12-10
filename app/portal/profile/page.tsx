import { Suspense } from "react";
import AuthGuard from "@/components/AuthGuard";
import PortalShell from "@/components/portal/PortalShell";
import ProfilePanel from "@/components/portal/ProfilePanel";
import "../portal.css";

export const metadata = { title: "My Profile · Other Officers' Portal" };

export default async function PortalProfilePage({ searchParams }: { searchParams: Promise<{ first?: string }> }) {
  const params = await searchParams;
  return (
    <AuthGuard roles={["OFFICER"]}>
      <PortalShell locked={Boolean(params.first)}>
        <Suspense fallback={null}>
          <ProfilePanel />
        </Suspense>
      </PortalShell>
    </AuthGuard>
  );
}
