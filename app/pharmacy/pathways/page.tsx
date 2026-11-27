import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import StaffSessionControl from "@/app/auth/staff-session-control";
import SiteBrand from "@/app/components/site-brand";
import PathwayWorksheet from "@/app/assessment/pathway-worksheet";
import { requireStaffPage } from "@/lib/auth/staff";
import { getPharmacyStore } from "@/lib/pharmacy/store";
import { validateId } from "@/lib/pharmacy/validation";
import type { PharmacyCase } from "@/lib/pharmacy/types";
import "@/app/assessment/pathway-worksheet.css";

export const metadata: Metadata = {
  title: "Minor ailment worksheet | Pharmacy Assistant",
  robots: { index: false, follow: false },
};

type Query = Promise<{ case?: string | string[]; review?: string | string[] }>;
export default function PathwayPage({ searchParams }: { searchParams: Query }) {
  return <Suspense fallback={<main className="pw-page" role="status">Opening the pharmacist worksheet…</main>}>
    <StaffWorksheet query={searchParams} />
  </Suspense>;
}

async function StaffWorksheet({ query }: { query: Query }) {
  const access = await requireStaffPage();
  const params = await query;
  let intake: PharmacyCase | undefined;
  let loadFailed = false;
  if (params.case !== undefined && !params.review) {
    try {
      const id = validateId(typeof params.case === "string" ? params.case : "");
      intake = await (await getPharmacyStore()).get(id);
    } catch {
      loadFailed = true;
    }
  }
  return <>
    {access.status === "authorized" && <StaffSessionControl email={access.user.email} />}
    <main className="pw-page">
      <header><SiteBrand /><Link href="/pharmacy">Pharmacy dashboard</Link></header>
      <h1>Minor ailment worksheet</h1>
      <p className="pw-intro">Review a fictional adult assessment and record the findings for the pharmacist’s decision.</p>
      {loadFailed ? <p role="alert">The selected intake could not be loaded. Open the case from the pharmacy dashboard and try again.</p>
        : <PathwayWorksheet key={params.review?.toString() || intake?.id || "new"} intake={intake && {
          id: intake.id, reference: intake.reference, summary: intake.summary, answers: intake.answers, outcome: intake.outcome,
        }} />}
    </main>
  </>;
}
