import type { Metadata } from "next";
import { Suspense } from "react";
import { requireStaffPage } from "@/lib/auth/staff";
import StaffSessionControl from "../../auth/staff-session-control";
import Dashboard from "./ui/dashboard";
import "./classroom.css";

export const metadata: Metadata = {
  title: "PharmAssist classroom | Pharmacy Assistant",
  description: "A staff classroom demo for fictional intake and prescription review.",
  robots: { index: false, follow: false },
};

export default function ClassroomPage() {
  return (
    <Suspense fallback={<main role="status">Opening the staff classroom…</main>}>
      <StaffClassroom />
    </Suspense>
  );
}

async function StaffClassroom() {
  const access = await requireStaffPage();
  return (
    <>
      {access.status === "authorized" && (
        <div className="classroom-staff-session"><StaffSessionControl email={access.user.email} /></div>
      )}
      <div className="pharmassist-classroom"><Dashboard /></div>
    </>
  );
}
