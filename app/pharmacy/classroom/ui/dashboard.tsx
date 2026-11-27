"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Bot,
  Check,
  ChevronRight,
  CircleHelp,
  ClipboardCheck,
  Code2,
  FileCheck2,
  FileText,
  FlaskConical,
  LayoutDashboard,
  Menu,
  MessageCircle,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Workflow,
  X,
} from "lucide-react";
import { CaseListResponseSchema, type CaseSummary } from "@/lib/classroom/case-contracts";
import { demoFetch } from "@/lib/classroom/client-demo";
import PrescriptionPanel from "./prescription-panel";
import PatientIntake from "./patient-intake";
import CaseRecords, {
  SavedCaseDialog,
  SavedCaseTable,
  type SampleCase,
} from "./case-records";
import Dialog from "./dialog";

const hostedDemo = true;
type Tab =
  | "Dashboard"
  | "Patient intake"
  | "Prescription review"
  | "Case records"
  | "Agent workspace";

type DemoCase = SampleCase;

const navigation: { label: Tab; icon: typeof LayoutDashboard }[] = [
  { label: "Dashboard", icon: LayoutDashboard },
  { label: "Patient intake", icon: MessageCircle },
  { label: "Prescription review", icon: FileCheck2 },
  { label: "Case records", icon: ClipboardCheck },
  { label: "Agent workspace", icon: Workflow },
];

const initialCases: DemoCase[] = [
  {
    id: "SYNTH-INT-001",
    patient: "Demo patient A",
    initials: "DA",
    title: "Seasonal allergy concerns",
    category: "Intake",
    status: "Awaiting review",
    time: "10:42 AM",
    color: "peach",
    note: "Authored synthetic example for demonstrating an intake summary. A pharmacist assessment has not been completed.",
  },
  {
    id: "SYNTH-RX-002",
    patient: "Demo patient B",
    initials: "DB",
    title: "Prescription document",
    category: "Prescription",
    status: "Awaiting review",
    time: "10:18 AM",
    color: "lavender",
    note: "Synthetic prescription review example. The document requires independent verification with the prescriber.",
  },
  {
    id: "SYNTH-INT-003",
    patient: "Demo patient C",
    initials: "DC",
    title: "Cold sore concerns",
    category: "Intake",
    status: "Awaiting review",
    time: "9:56 AM",
    color: "sage",
    note: "Authored synthetic example. The prototype can demonstrate a scope check for cold sores without diagnosing a patient.",
  },
  {
    id: "SYNTH-RX-004",
    patient: "Demo patient D",
    initials: "DD",
    title: "Document details to verify",
    category: "Prescription",
    status: "Awaiting review",
    time: "9:30 AM",
    color: "sand",
    note: "Sample document workflow. A visual or OCR finding cannot establish whether a prescription is authentic.",
  },
  {
    id: "SYNTH-INT-005",
    patient: "Demo patient E",
    initials: "DE",
    title: "Intake draft",
    category: "Intake",
    status: "Intake in progress",
    time: "9:15 AM",
    color: "peach",
    note: "This fixture represents an unfinished conversation. Start a fresh synthetic intake to try the guided questions.",
  },
  {
    id: "SYNTH-INT-006",
    patient: "Demo patient F",
    initials: "DF",
    title: "Intake draft",
    category: "Intake",
    status: "Intake in progress",
    time: "9:02 AM",
    color: "lavender",
    note: "This fixture represents an unfinished conversation. Only fictional example responses should be entered.",
  },
];

function SectionHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="section-heading">
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  );
}

function WorkloadChart() {
  const points = [
    { day: "Mon", intake: 6, rx: 3 },
    { day: "Tue", intake: 9, rx: 4 },
    { day: "Wed", intake: 7, rx: 4 },
    { day: "Thu", intake: 11, rx: 5 },
    { day: "Fri", intake: 8, rx: 4 },
    { day: "Sat", intake: 5, rx: 3 },
    { day: "Sun", intake: 3, rx: 2 },
  ];
  return (
    <div
      className="workload-chart"
      role="img"
      aria-label="Sample activity chart: fictional weekly intake and document review counts. Monday 6 and 3, Tuesday 9 and 4, Wednesday 7 and 4, Thursday 11 and 5, Friday 8 and 4, Saturday 5 and 3, Sunday 3 and 2."
    >
      <div className="chart-scale">
        <span>15</span>
        <span>10</span>
        <span>5</span>
        <span>0</span>
      </div>
      <div className="chart-plot">
        <div className="chart-grid">
          <i />
          <i />
          <i />
          <i />
        </div>
        <div className="chart-columns">
          {points.map((point, index) => (
            <div
              className={`chart-column ${index === 0 ? "current" : ""}`}
              key={point.day}
            >
              <div className="bar-pair">
                <div
                  className="bar intake-bar"
                  style={{ height: `${(point.intake / 15) * 100}%` }}
                  title={`${point.intake} demo intakes`}
                />
                <div
                  className="bar rx-bar"
                  style={{ height: `${(point.rx / 15) * 100}%` }}
                  title={`${point.rx} demo document reviews`}
                />
              </div>
              <span>{point.day}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Dashboard({
  savedCases,
  setTab,
  onOpenSaved,
}: {
  savedCases: CaseSummary[];
  setTab: (tab: Tab) => void;
  onOpenSaved: (id: string) => void;
}) {
  const [queueFilter, setQueueFilter] = useState<
    "All cases" | "Intake" | "Prescription"
  >("All cases");
  const metrics = [
    {
      title: "Saved demo cases",
      value: String(savedCases.length).padStart(2, "0"),
      caption: "Local snapshots you can reopen",
      icon: ClipboardCheck,
      tone: "orange",
    },
    {
      title: "Saved assessments",
      value: String(
        savedCases.filter((item) => item.kind === "assessment").length,
      ).padStart(2, "0"),
      caption: "Answers and assessment summaries",
      icon: MessageCircle,
      tone: "gold",
    },
    {
      title: "Document reviews",
      value: String(
        savedCases.filter((item) => item.kind === "prescription").length,
      ).padStart(2, "0"),
      caption: "Transcripts and recorded decisions",
      icon: FileCheck2,
      tone: "green",
    },
    {
      title: "Live AI connections",
      value: "00",
      caption: "Scripted agents are available",
      icon: Workflow,
      tone: "purple",
    },
  ];
  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="greeting">
            <span className="sun-dot" />
            {hostedDemo ? "Classroom demo workspace" : "Local capstone workspace"}
          </div>
          <h1>
            Your pharmacy,
            <br />
            <em>at a glance.</em>
          </h1>
        </div>
        <div className="welcome-actions">
          <button
            className="button secondary"
            onClick={() => setTab("Prescription review")}
          >
            <FileText size={17} />
            Review prescription
          </button>
          <button
            className="button primary"
            onClick={() => setTab("Patient intake")}
          >
            <Plus size={18} />
            Open patient intake
          </button>
        </div>
      </div>
      <div className="metric-grid">
        {metrics.map(({ title, value, caption, icon: Icon, tone }) => (
          <article className="metric-card" key={title}>
            <div className="metric-top">
              <span>{title}</span>
              <div className={`metric-icon ${tone}`}>
                <Icon size={18} />
              </div>
            </div>
            <div className="metric-value">
              {value}
              <span className="metric-demo">DEMO</span>
            </div>
            <p>{caption}</p>
          </article>
        ))}
      </div>
      <div className="dashboard-columns">
        <div className="dashboard-left">
          <section className="panel activity-panel">
            <SectionHeading
              title="A week in the workspace"
              description="Sample activity, so you can see the bigger picture."
              action={
                <span className="small-pill">
                  <Activity size={13} />
                  Sample week
                </span>
              }
            />
            <div className="chart-summary">
              <strong>
                74<span>sample workflow events</span>
              </strong>
              <div className="chart-legend">
                <span>
                  <i className="legend-intake" />
                  Patient intake
                </span>
                <span>
                  <i className="legend-rx" />
                  Prescription review
                </span>
              </div>
            </div>
            <WorkloadChart />
            <div className="chart-footer">
              <FlaskConical size={13} />
              <span>Illustrative fixture data · no clinical predictions</span>
            </div>
          </section>
          <section className="panel queue-panel">
            <SectionHeading
              title="Your recently saved cases"
              description="Reopen the answers, result, and recorded review decision."
              action={
                <button
                  className="text-button"
                  onClick={() => setTab("Case records")}
                >
                  View all records <ArrowUpRight size={15} />
                </button>
              }
            />
            <div className="filter-tabs">
              {(["All cases", "Intake", "Prescription"] as const).map(
                (filter) => (
                  <button
                    key={filter}
                    className={queueFilter === filter ? "selected" : ""}
                    onClick={() => setQueueFilter(filter)}
                  >
                    {filter}
                    {filter === "All cases" && <span>{savedCases.length}</span>}
                  </button>
                ),
              )}
            </div>
            <SavedCaseTable
              cases={savedCases
                .filter(
                  (item) =>
                    queueFilter === "All cases" ||
                    (queueFilter === "Intake"
                      ? item.kind === "assessment"
                      : item.kind === "prescription"),
                )
                .slice(0, 4)}
              onOpen={onOpenSaved}
              compact
            />
          </section>
        </div>
        <aside className="dashboard-right">
          <section className="panel agents-panel">
            <div className="agent-heading">
              <div className="agent-heading-icon">
                <Sparkles size={18} />
              </div>
              <span className="eyebrow">YOUR SUPPORT TEAM</span>
              <span className="quiet-dot" />
            </div>
            <h2>
              Three agents.
              <br />
              One clearer workflow.
            </h2>
            <p>
              Each agent has a focused role.
              <br />
              You make the clinical decisions.
            </p>
            <div className="agent-list">
              <AgentRow
                name="Intake agent"
                description="Guided, structured questions"
                icon={MessageCircle}
                status="Scripted"
              />
              <AgentRow
                name="Scope checker"
                description="Ontario reference lookup"
                icon={ShieldCheck}
                status="Rules"
              />
              <AgentRow
                name="Document reviewer"
                description="Synthetic document parser"
                icon={FileCheck2}
                status="Parser"
              />
            </div>
            <button
              className="button agent-button"
              onClick={() => setTab("Agent workspace")}
            >
              Explore the agent workspace <ArrowRight size={16} />
            </button>
            <div className="agent-footnote">
              <span />
              Local OCR available · no diagnostic LLM
            </div>
          </section>
          <section className="milestone-card">
            <div className="milestone-top">
              <span className="eyebrow">CAPSTONE PROGRESS</span>
              <Code2 size={17} />
            </div>
            <h3>
              Intake, extraction,
              <br />
              and saved reviews.
            </h3>
            <p>A complete local workflow, from draft to saved review.</p>
            <div className="milestone-date">
              <div className="date-square">
                <span>BUILD</span>
                <strong>02</strong>
              </div>
              <div>
                <strong>Working prototype</strong>
                <span>Review · OCR · local case records</span>
              </div>
            </div>
          </section>
          <section className="privacy-note">
            <ShieldCheck size={17} />
            <div>
              <strong>A thoughtful starting point</strong>
              <p>
                Saved synthetic snapshots stay on this computer. No patient
                care, prescriptions, or clinical decisions are automated.
              </p>
            </div>
          </section>
        </aside>
      </div>
    </>
  );
}

function AgentRow({
  name,
  description,
  icon: Icon,
  status,
}: {
  name: string;
  description: string;
  icon: typeof Bot;
  status: string;
}) {
  return (
    <div className="agent-row">
      <div className="agent-icon">
        <Icon size={17} />
      </div>
      <div>
        <strong>{name}</strong>
        <span>{description}</span>
      </div>
      <span className="agent-status">{status}</span>
    </div>
  );
}

function AgentWorkspace({ setTab }: { setTab: (tab: Tab) => void }) {
  const agents = [
    {
      name: "Patient intake",
      number: "01",
      icon: MessageCircle,
      current: "Scripted questions + validated answers",
      future: "PydanticAI typed conversation agent",
      description:
        "Collect a structured history and preserve what is still unknown.",
      action: "Try the conversation",
      tab: "Patient intake" as Tab,
    },
    {
      name: "Clinical & scope review",
      number: "02",
      icon: ShieldCheck,
      current: "Two reference-based demo pathways",
      future: "TypeSafe classifier + reviewed rules",
      description:
        "Keep condition hypotheses separate from prescribing authority.",
      action: "Try a scope check",
      tab: "Patient intake" as Tab,
    },
    {
      name: "Prescription review",
      number: "03",
      icon: FileCheck2,
      current: "Local image OCR + text PDF parsing",
      future: "Typed model-assisted document review",
      description:
        "Extract information and flag details for prescriber verification.",
      action: "Try document review",
      tab: "Prescription review" as Tab,
    },
  ];
  return (
    <div className="workflow-page">
      <div className="page-intro">
        <span className="eyebrow">AGENT WORKSPACE</span>
        <h1>Small roles. Shared context.</h1>
        <p>
          A transparent view of today&apos;s prototype and the connections to
          build next.
        </p>
      </div>
      <div className="workspace-status">
        <div className="workspace-status-icon">
          <Workflow size={23} />
        </div>
        <div>
          <strong>Scripted demo is running</strong>
          <p>
            {hostedDemo
              ? "This browser runs the intake, reads documents and stores the fictional cases you save."
              : "Local endpoints run the scripted assessment, read documents and save fictional cases."}
          </p>
        </div>
        <span className="small-pill">
          <span className="quiet-dot" />0 live providers
        </span>
      </div>
      <div className="workspace-agent-grid">
        {agents.map(
          ({
            name,
            number,
            icon: Icon,
            current,
            future,
            description,
            action,
            tab,
          }) => (
            <section className="panel workspace-agent" key={name}>
              <div className="workspace-agent-top">
                <span className="workspace-agent-icon">
                  <Icon size={22} />
                </span>
                <span className="agent-number">{number}</span>
              </div>
              <h2>{name}</h2>
              <p>{description}</p>
              <div className="agent-detail">
                <span className="field-label">AVAILABLE IN THIS PROTOTYPE</span>
                <strong>
                  <Check size={14} />
                  {current}
                </strong>
              </div>
              <div className="agent-detail future">
                <span className="field-label">NEXT INTEGRATION</span>
                <strong>
                  <Code2 size={14} />
                  {future}
                </strong>
              </div>
              <button className="text-button" onClick={() => setTab(tab)}>
                {action}
                <ArrowRight size={15} />
              </button>
            </section>
          ),
        )}
      </div>
      <section className="panel pipeline-panel">
        <SectionHeading
          title="How the pieces connect"
          description="The demo validates inputs and prepares a summary for review."
        />
        <div className="pipeline">
          <div>
            <MessageCircle size={24} />
            <strong>Chat or file</strong>
            <span>Synthetic input</span>
          </div>
          <ArrowRight className="pipeline-arrow" size={22} />
          <div>
            <Code2 size={24} />
            <strong>{hostedDemo ? "Browser" : "Next.js API"}</strong>
            <span>{hostedDemo ? "Zod validation" : "Session + Zod validation"}</span>
          </div>
          <ArrowRight className="pipeline-arrow" size={22} />
          <div>
            <Bot size={24} />
            <strong>Typed agent adapter</strong>
            <span>Scripted today</span>
          </div>
          <ArrowRight className="pipeline-arrow" size={22} />
          <div>
            <ClipboardCheck size={24} />
            <strong>Review summary</strong>
            <span>Evidence + limitations</span>
          </div>
          <ArrowRight className="pipeline-arrow" size={22} />
          <div className="pipeline-human">
            <Stethoscope size={24} />
            <strong>Pharmacist</strong>
            <span>Independent review</span>
          </div>
        </div>
      </section>
      <section className="integration-panel">
        <div>
          <span className="eyebrow">THE NEXT BUILDING BLOCK</span>
          <h2>Connect a typed AI service.</h2>
          <p>
            Use a chat-capable model for intake and TypeSafe through PydanticAI
            for structured classification experiments. Call the Python service
            from the server adapter and validate returned JSON before displaying
            it. The document pipeline already supports local image OCR and
            embedded PDF text; scanned PDF pages can be supplied as images or
            entered manually.
          </p>
          <p className="integration-note">
            Model output is a hypothesis with evidence. Probabilities require
            validation and calibration; prescription authenticity requires
            independent verification.
          </p>
        </div>
        <div className="integration-code">
          <div>
            <span />
            <span />
            <span />
            <strong>Planned integration contract</strong>
          </div>
          <pre>
            <code>{`Next.js server\n  → Python agent service\n  → typed JSON response\n  → schema validation\n  → pharmacist review`}</code>
          </pre>
          <span className="code-status">
            <Code2 size={13} />
            API credentials stay on the server
          </span>
        </div>
      </section>
    </div>
  );
}

export default function ClassroomDashboard() {
  const [tab, setTab] = useState<Tab>("Dashboard");
  const [savedCases, setSavedCases] = useState<CaseSummary[]>([]);
  const [recordsLoading, setRecordsLoading] = useState(true);
  const [recordsError, setRecordsError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [selectedSample, setSelectedSample] = useState<DemoCase | null>(null);
  const [selectedSaved, setSelectedSaved] = useState<string | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [intakeVersion, setIntakeVersion] = useState(0);
  const [intakeStarted, setIntakeStarted] = useState(false);
  const [rxStarted, setRxStarted] = useState(false);
  const [rxVersion, setRxVersion] = useState(0);
  const recordsSequence = useRef(0);
  const fetchRecords = useCallback(() => {
    const sequence = ++recordsSequence.current;
    return demoFetch("/api/cases", { action: "list" }, CaseListResponseSchema)
      .then((result) => {
        if (sequence === recordsSequence.current) setSavedCases(result.cases);
      })
      .catch((reason: unknown) => {
        if (sequence === recordsSequence.current)
          setRecordsError(
            reason instanceof Error
              ? reason.message
              : "Saved records could not be loaded.",
          );
      })
      .finally(() => {
        if (sequence === recordsSequence.current) setRecordsLoading(false);
      });
  }, []);
  const loadRecords = useCallback(() => {
    setRecordsLoading(true);
    setRecordsError(null);
    return fetchRecords();
  }, [fetchRecords]);
  useEffect(() => {
    void fetchRecords();
  }, [fetchRecords]);
  const navigate = (next: Tab) => {
    setTab(next);
    setMobileMenuOpen(false);
    if (next === "Patient intake") setIntakeStarted(true);
    if (next === "Prescription review") setRxStarted(true);
    if (next === "Case records") void loadRecords();
  };
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (!mobileMenuOpen && !notificationsOpen) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
        setNotificationsOpen(false);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [mobileMenuOpen, notificationsOpen]);
  function onSaved() {
    void loadRecords();
    setToast("Synthetic case saved. Reopen it in Case records.");
  }
  function startSample() {
    if (!selectedSample) return;
    if (selectedSample.category === "Intake") {
      setIntakeVersion((value) => value + 1);
      navigate("Patient intake");
    } else {
      setRxVersion((value) => value + 1);
      navigate("Prescription review");
    }
    setSelectedSample(null);
  }
  return (
    <div className="app-shell">
      {mobileMenuOpen && (
        <button
          className="sidebar-scrim"
          aria-label="Close navigation"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}
      <aside className={`sidebar ${mobileMenuOpen ? "mobile-open" : ""}`}>
        <button
          className="brand"
          onClick={() => navigate("Dashboard")}
          aria-label="PharmAssist dashboard"
        >
          <span className="brand-symbol">
            <Plus size={24} strokeWidth={2.5} />
          </span>
          <span>
            Pharm<span className="brand-light">Assist</span>
            <small>THE PHARMACY WORKSPACE</small>
          </span>
        </button>
        <div className="workspace-switch">
          <span className="workspace-mark">P</span>
          <div>
            <strong>Capstone pharmacy</strong>
            <span>Ontario · {hostedDemo ? "classroom demo" : "local demo"}</span>
          </div>
          <FlaskConical size={15} />
        </div>
        <span className="nav-label">WORKSPACE</span>
        <nav>
          {navigation.map(({ label, icon: Icon }) => (
            <button
              key={label}
              className={`nav-item ${tab === label ? "active" : ""}`}
              onClick={() => navigate(label)}
            >
              <Icon size={19} />
              <span>{label}</span>
              {label === "Case records" && (
                <span className="nav-count">{savedCases.length}</span>
              )}
              {tab === label && <span className="nav-active-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="prototype-card">
            <div>
              <span className="prototype-dot" />
              {hostedDemo ? "CLASSROOM PROTOTYPE" : "LOCAL PROTOTYPE"}
            </div>
            <strong>Built for a better next step.</strong>
            <span>COMP385 · Group 3</span>
            <button onClick={() => navigate("Agent workspace")}>
              See what is connected <ArrowUpRight size={14} />
            </button>
          </div>
          <button
            className="sidebar-help"
            onClick={() => navigate("Agent workspace")}
          >
            <CircleHelp size={17} />
            Demo & integration guide
            <ArrowUpRight size={14} />
          </button>
          <div className="sidebar-profile">
            <span className="profile-avatar">RC</span>
            <div>
              <strong>Royian C.</strong>
              <span>Student workspace</span>
            </div>
            <span className="profile-dot" />
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-menu-button"
              aria-label="Open navigation"
              onClick={() => setMobileMenuOpen(true)}
            >
              <Menu size={21} />
            </button>
            <a className="classroom-back-link" href="/pharmacy">Staff workspace</a>
            <ChevronRight size={14} />
            <strong>{tab === "Dashboard" ? "Overview" : tab}</strong>
          </div>
          <div className="header-right">
            <form
              className="header-search"
              onSubmit={(event) => {
                event.preventDefault();
                navigate("Case records");
              }}
            >
              <Search size={15} />
              <input
                placeholder="Search saved cases"
                aria-label="Search cases"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <button type="submit" aria-label="Find saved cases">
                <ArrowRight size={13} />
              </button>
            </form>
            <div className="header-divider" />
            <div className="notification-wrap">
              <button
                className={`icon-button notification-button ${notificationsOpen ? "pressed" : ""}`}
                aria-label="Show demo activity"
                aria-expanded={notificationsOpen}
                onClick={() => setNotificationsOpen((value) => !value)}
              >
                <Bell size={18} />
                <span />
              </button>
              {notificationsOpen && (
                <div className="notification-popover">
                  <div>
                    <strong>Workspace activity</strong>
                    <button
                      className="icon-button"
                      onClick={() => setNotificationsOpen(false)}
                      aria-label="Close activity"
                    >
                      <X size={15} />
                    </button>
                  </div>
                  <p>
                    <span className="activity-dot" />
                    {savedCases.length} synthetic snapshots saved locally.
                  </p>
                  <p>
                    <span className="activity-dot orange" />
                    Intake, OCR, and review workflows are available.
                  </p>
                  <button
                    onClick={() => {
                      setNotificationsOpen(false);
                      navigate("Case records");
                    }}
                  >
                    Open saved case records
                    <ArrowRight size={14} />
                  </button>
                </div>
              )}
            </div>
            <span className="topbar-avatar">RC</span>
          </div>
        </header>
        <main className="main-content">
          <div className="demo-banner">
            <span className="demo-banner-icon">
              <FlaskConical size={14} />
            </span>
            <strong>EXPERIMENT · SYNTHETIC DATA · NOT FOR PATIENT CARE</strong>
            <span className="demo-banner-detail">
              {hostedDemo ? "Inputs and cases stay in this browser" : "Local capstone prototype"}
            </span>
            <span className="demo-mode">
              <span />
              Demo mode
            </span>
          </div>
          {tab === "Dashboard" && (
            <>
              {recordsError && (
                <div className="inline-error records-error" role="alert">
                  <span>{recordsError}</span>
                  <button onClick={() => void loadRecords()}>
                    Retry records
                  </button>
                </div>
              )}
              <Dashboard
                savedCases={savedCases}
                setTab={navigate}
                onOpenSaved={setSelectedSaved}
              />
            </>
          )}
          {intakeStarted && (
            <div hidden={tab !== "Patient intake"}>
              <PatientIntake onSaved={onSaved} intakeVersion={intakeVersion} />
            </div>
          )}
          {rxStarted && (
            <div hidden={tab !== "Prescription review"}>
              <PrescriptionPanel key={rxVersion} onSaved={onSaved} />
            </div>
          )}
          {tab === "Case records" && (
            <CaseRecords
              cases={savedCases}
              samples={initialCases}
              query={query}
              setQuery={setQuery}
              onOpen={setSelectedSaved}
              onSample={setSelectedSample}
              loading={recordsLoading}
              error={recordsError}
              onRefresh={() => void loadRecords()}
            />
          )}
          {tab === "Agent workspace" && <AgentWorkspace setTab={navigate} />}
          <footer className="main-footer">
            <span>
              PharmAssist <span>·</span> COMP385 AI capstone
            </span>
            <span>Made for learning. Designed for review.</span>
          </footer>
        </main>
      </div>
      {selectedSample && (
        <Dialog
          title="Sample case"
          onClose={() => setSelectedSample(null)}
          testId="sample-case-dialog"
        >
          <span
            className={`patient-avatar modal-avatar ${selectedSample.color}`}
          >
            {selectedSample.initials}
          </span>
          <h3 className="sample-dialog-title">{selectedSample.title}</h3>
          <p className="modal-case-id">{selectedSample.id} · FIXTURE</p>
          <div className="modal-case-body">
            <p>{selectedSample.note}</p>
          </div>
          <div className="modal-note">
            <FlaskConical size={15} />
            Fixed sample · no saved case to resume
          </div>
          <button className="button primary" onClick={startSample}>
            {selectedSample.category === "Intake"
              ? "Start new intake"
              : "Start new prescription review"}
            <ArrowRight size={16} />
          </button>
        </Dialog>
      )}
      {selectedSaved && (
        <SavedCaseDialog
          id={selectedSaved}
          onClose={() => setSelectedSaved(null)}
          onDeleted={() => {
            void loadRecords();
            setToast(
              "Saved synthetic case deleted. Sample fixtures are unchanged.",
            );
          }}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <span>
            <Check size={15} />
          </span>
          {toast}
          <button
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
