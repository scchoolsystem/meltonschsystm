import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { issueLeavingCertificate } from "@/lib/leaving-certs.functions";
import { useAuth } from "@/hooks/use-auth";
import {
  Card, CardContent, CardHeader, CardTitle, CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/components/ui/alert";
import {
  Tabs, TabsContent, TabsList, TabsTrigger,
} from "@/components/ui/tabs";
import {
  Loader2, GraduationCap, TrendingUp, RefreshCw,
  AlertTriangle, CheckCircle2, Edit2, Clock, History,
  ArrowRight, Shield, Search, ChevronDown, ChevronUp,
  FileText, Users, Award, X,
} from "lucide-react";
import { useState, useMemo, useEffect, useRef } from "react";
import { toast } from "sonner";
import { format } from "date-fns";

export const Route = createFileRoute("/_app/admin/promotion")({
  component: PromotionPage,
});

type Decision = "promote" | "repeat" | "graduate" | "transfer_out" | "inactive";

interface PreviewRow {
  student_id: string;
  student_name: string;
  admission_no: string;
  current_class_name: string;
  next_class_name: string | null;
  final_average: number;
  pass_threshold: number;
  is_terminal_class: boolean;
  suggested_decision: Decision;
  // UI overrides
  decision: Decision;
  override_reason?: string;
  is_overridden?: boolean;
}

const DECISION_META: Record<
  Decision,
  { label: string; color: string; badgeVariant: "default" | "secondary" | "destructive" | "outline" }
> = {
  promote: {
    label: "Promote",
    color: "text-emerald-600 dark:text-emerald-400",
    badgeVariant: "default",
  },
  graduate: {
    label: "Graduate",
    color: "text-amber-600 dark:text-amber-400",
    badgeVariant: "secondary",
  },
  repeat: {
    label: "Repeat",
    color: "text-red-600 dark:text-red-400",
    badgeVariant: "destructive",
  },
  transfer_out: {
    label: "Transfer Out",
    color: "text-purple-600 dark:text-purple-400",
    badgeVariant: "outline",
  },
  inactive: {
    label: "Inactive",
    color: "text-slate-500",
    badgeVariant: "outline",
  },
};

function DecisionBadge({ decision }: { decision: Decision }) {
  const meta = DECISION_META[decision];
  return (
    <Badge variant={meta.badgeVariant} className="gap-1 font-medium">
      {decision === "promote" && <TrendingUp className="w-3 h-3" />}
      {decision === "graduate" && <GraduationCap className="w-3 h-3" />}
      {decision === "repeat" && <RefreshCw className="w-3 h-3" />}
      {meta.label}
    </Badge>
  );
}

function PromotionPage() {
  const { isAdmin, session } = useAuth();
  const qc = useQueryClient();

  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterDecision, setFilterDecision] = useState<string>("all");
  const [filterClass, setFilterClass] = useState<string>("all");
  const [overrideTarget, setOverrideTarget] = useState<PreviewRow | null>(null);
  const [overrideDecision, setOverrideDecision] = useState<Decision>("promote");
  const [overrideReason, setOverrideReason] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sortField, setSortField] = useState<"name" | "class" | "avg" | "decision">("class");
  const [sortAsc, setSortAsc] = useState(true);
  const [certSummary, setCertSummary] = useState<{ issued: number; alreadyHad: number; failed: number } | null>(null);
  const [certIssuing, setCertIssuing] = useState(false);

  // School context
  const { data: schoolId } = useQuery({
    queryKey: ["current-school-id"],
    queryFn: async () => {
      const { data } = await supabase.rpc("current_user_school");
      return data as string | null;
    },
  });

  // Promotion settings
  const { data: settings } = useQuery({
    queryKey: ["promotion-settings", schoolId],
    queryFn: async () => {
      if (!schoolId) return null;
      const { data } = await supabase
        .from("school_promotion_settings")
        .select("*")
        .eq("school_id", schoolId)
        .maybeSingle();
      return data;
    },
    enabled: !!schoolId,
  });

  // Class structure
  const { data: classStructure = [] } = useQuery({
    queryKey: ["class-structure", schoolId],
    queryFn: async () => {
      if (!schoolId) return [];
      const { data } = await supabase
        .from("school_class_structure")
        .select("*")
        .eq("school_id", schoolId)
        .order("sort_order");
      return data ?? [];
    },
    enabled: !!schoolId,
  });

  // History
  const { data: history = [], isLoading: historyLoading } = useQuery({
    queryKey: ["promotion-history", schoolId],
    queryFn: async () => {
      if (!schoolId) return [];
      const { data, error } = await supabase
        .from("student_promotion_history")
        .select(`
          *,
          students!student_id(first_name, last_name, admission_no)
        `)
        .eq("school_id", schoolId)
        .order("finalised_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!schoolId,
  });

  // Years that actually have exams. Default to the latest year whose exams are all completed
  // (the year that is really ready to promote) instead of blindly using the calendar year —
  // opening this in January would otherwise pick a year with no marks at all.
  const { data: examYearRows = [] } = useQuery({
    queryKey: ["promotion-exam-years", schoolId],
    enabled: !!schoolId,
    queryFn: async () => {
      const { data } = await supabase.from("exams").select("year,status").eq("school_id", schoolId!);
      return (data ?? []) as { year: number; status: string }[];
    },
  });
  const examYears = useMemo(
    () => Array.from(new Set(examYearRows.map((e) => Number(e.year)))).sort((a, b) => b - a),
    [examYearRows],
  );
  const yearOptions = useMemo(
    () => Array.from(new Set([...examYears, currentYear - 1, currentYear, currentYear + 1])).sort((a, b) => b - a),
    [examYears, currentYear],
  );
  const yearTouched = useRef(false);
  useEffect(() => {
    if (yearTouched.current || examYears.length === 0) return;
    const done = examYears.filter(
      (y) => y <= currentYear && examYearRows.filter((e) => Number(e.year) === y).every((e) => e.status === "completed"),
    );
    const pick = done[0] ?? examYears.find((y) => y <= currentYear) ?? currentYear;
    setSelectedYear(pick);
  }, [examYears, examYearRows, currentYear]);

  // Pre-flight checks (open exams, unverified / missing marks, unmapped classes, empty year).
  const [acknowledged, setAcknowledged] = useState(false);
  const { data: readiness } = useQuery({
    queryKey: ["promotion-readiness", schoolId, selectedYear, loaded],
    enabled: !!schoolId && loaded,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("promotion_readiness", {
        p_school_id: schoolId,
        p_year: selectedYear,
      });
      if (error) return null;
      return data as { ready: boolean; blocking: { code: string; message: string }[] };
    },
  });
  const blocking = readiness?.blocking ?? [];

  // Preview RPC
  const previewMutation = useMutation({
    mutationFn: async () => {
      if (!schoolId) throw new Error("No school context");
      const { data, error } = await supabase.rpc("preview_promotion", {
        p_school_id: schoolId,
        p_academic_year: selectedYear,
      });
      if (error) throw error;
      return (data ?? []) as Omit<PreviewRow, "decision" | "is_overridden">[];
    },
    onSuccess: (data) => {
      const mapped: PreviewRow[] = data.map((r) => ({
        ...r,
        decision: r.suggested_decision as Decision,
        is_overridden: false,
        override_reason: "",
      }));
      setRows(mapped);
      setLoaded(true);
      toast.success(`Loaded ${mapped.length} students`);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const issueCert = useServerFn(issueLeavingCertificate);

  // Run promotion
  const runMutation = useMutation({
    mutationFn: async () => {
      if (!schoolId) throw new Error("No school context");
      const decisions = rows.map((r) => ({
        student_id: r.student_id,
        decision: r.decision,
        reason: r.override_reason ?? "",
      }));
      // The server uses the real logged-in user (not an id sent from here), checks your role and
      // school, and refuses to run if the readiness checks fail unless you explicitly acknowledged them.
      const { data, error } = await (supabase as any).rpc("run_promotion_safe", {
        p_school_id: schoolId,
        p_academic_year: selectedYear,
        p_decisions: decisions,
        p_acknowledge: acknowledged,
      });
      if (error) throw error;
      return data as { processed: number; errors: number; error_list: any[] };
    },
    onSuccess: async (result) => {
      setConfirmOpen(false);
      if (result.errors > 0) {
        toast.warning(`Promotion completed with ${result.errors} errors. ${result.processed} students processed.`);
      } else {
        toast.success(`Promotion complete! ${result.processed} students processed.`);
      }

      // Auto-issue leaving certificates for everyone who graduated in this
      // run — no need to open Leaving Certificates and add each one by
      // hand. Skips anyone who already has a "completion" certificate
      // (e.g. this run gets re-triggered), and manual issuing from the
      // Leaving Certificates page still works exactly as before for
      // transfers/withdrawals/expulsions or one-off corrections.
      const graduateIds = rows.filter((r) => r.decision === "graduate").map((r) => r.student_id);
      if (graduateIds.length > 0 && schoolId) {
        setCertIssuing(true);
        try {
          const { data: existing } = await supabase
            .from("leaving_certificates")
            .select("student_id")
            .eq("school_id", schoolId)
            .eq("reason", "completion")
            .in("student_id", graduateIds);
          const alreadyHad = new Set((existing ?? []).map((c: any) => c.student_id));
          const toIssue = graduateIds.filter((id) => !alreadyHad.has(id));

          let issued = 0, failed = 0;
          for (const student_id of toIssue) {
            try {
              await issueCert({
                data: {
                  student_id,
                  leaving_date: new Date().toISOString().slice(0, 10),
                  reason: "completion",
                  conduct: "good",
                  achievements: `Completed studies — ${selectedYear} promotion run.`,
                },
              });
              issued++;
            } catch {
              failed++;
            }
          }

          setCertSummary({ issued, alreadyHad: alreadyHad.size, failed });
          if (issued > 0) {
            toast.success(
              `${issued} leaving certificate${issued === 1 ? "" : "s"} auto-issued for graduating students.`
            );
          }
          if (failed > 0) {
            toast.warning(`${failed} leaving certificate${failed === 1 ? "" : "s"} could not be auto-issued — issue them manually from Leaving Certificates.`);
          }
        } finally {
          setCertIssuing(false);
        }
      }

      setRows([]);
      setLoaded(false);
      setAcknowledged(false);
      qc.invalidateQueries({ queryKey: ["promotion-history"] });
      qc.invalidateQueries({ queryKey: ["students"] });
      qc.invalidateQueries({ queryKey: ["leaving-certs"] });
    },
    onError: (e: any) =>
      toast.error(String(e?.message ?? e).replace(/^PROMOTION_NOT_READY:\s*/, "Not ready: ")),
  });

  function applyOverride() {
    if (!overrideTarget) return;
    if (!overrideReason.trim()) {
      toast.error("Please provide a reason for the override");
      return;
    }
    setRows((prev) =>
      prev.map((r) =>
        r.student_id === overrideTarget.student_id
          ? {
              ...r,
              decision: overrideDecision,
              override_reason: overrideReason,
              is_overridden: r.suggested_decision !== overrideDecision,
            }
          : r
      )
    );
    setOverrideTarget(null);
    setOverrideReason("");
    toast.success("Override applied — confirm to finalise");
  }

  // Distinct classes for filter
  const classOptions = useMemo(
    () => [...new Set(rows.map((r) => r.current_class_name))].sort(),
    [rows]
  );

  // Filtered + sorted rows
  const displayRows = useMemo(() => {
    let list = [...rows];
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      list = list.filter(
        (r) =>
          r.student_name.toLowerCase().includes(q) ||
          r.admission_no.toLowerCase().includes(q)
      );
    }
    if (filterDecision !== "all") list = list.filter((r) => r.decision === filterDecision);
    if (filterClass !== "all") list = list.filter((r) => r.current_class_name === filterClass);

    list.sort((a, b) => {
      let cmp = 0;
      if (sortField === "name") cmp = a.student_name.localeCompare(b.student_name);
      else if (sortField === "class") cmp = a.current_class_name.localeCompare(b.current_class_name);
      else if (sortField === "avg") cmp = a.final_average - b.final_average;
      else if (sortField === "decision") cmp = a.decision.localeCompare(b.decision);
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [rows, searchTerm, filterDecision, filterClass, sortField, sortAsc]);

  function toggleSort(field: typeof sortField) {
    if (sortField === field) setSortAsc((a) => !a);
    else { setSortField(field); setSortAsc(true); }
  }

  function SortIcon({ field }: { field: typeof sortField }) {
    if (sortField !== field) return null;
    return sortAsc
      ? <ChevronUp className="w-3 h-3 inline ml-1" />
      : <ChevronDown className="w-3 h-3 inline ml-1" />;
  }

  // Summary counts
  const summary = useMemo(() => ({
    total: rows.length,
    promote: rows.filter((r) => r.decision === "promote").length,
    repeat: rows.filter((r) => r.decision === "repeat").length,
    graduate: rows.filter((r) => r.decision === "graduate").length,
    other: rows.filter((r) => !["promote", "repeat", "graduate"].includes(r.decision)).length,
    overrides: rows.filter((r) => r.is_overridden).length,
  }), [rows]);

  const hasClassStructure = classStructure.length > 0;
  const hasSettings = !!settings;

  if (!isAdmin) {
    return (
      <div className="p-6">
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            Admins only.
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      <div>
        <h1 className="text-3xl font-bold">Academic Year Promotion</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Preview, adjust, and finalise student promotion decisions at the end of an academic year.
        </p>
      </div>

      {certSummary && (
        <Alert className="border-emerald-300 bg-emerald-50 dark:bg-emerald-950/20 relative">
          <Award className="w-4 h-4 text-emerald-600" />
          <AlertTitle className="text-emerald-800 dark:text-emerald-400">Leaving certificates for graduates</AlertTitle>
          <AlertDescription className="text-emerald-700 dark:text-emerald-500">
            <span>
              {certSummary.issued} auto-issued
              {certSummary.alreadyHad > 0 && `, ${certSummary.alreadyHad} already had one`}
              {certSummary.failed > 0 && `, ${certSummary.failed} failed — issue those manually`}.
            </span>
            <Button size="sm" variant="outline" className="ml-3 h-7 text-xs gap-1.5 bg-white" asChild>
              <Link to="/admin/leaving-certificates">
                <FileText className="w-3 h-3" /> View & print
              </Link>
            </Button>
          </AlertDescription>
          <button
            className="absolute top-3 right-3 text-emerald-600/60 hover:text-emerald-800"
            onClick={() => setCertSummary(null)}
            aria-label="Dismiss"
          >
            <X className="w-4 h-4" />
          </button>
        </Alert>
      )}
      {certIssuing && !certSummary && (
        <Alert className="border-blue-200 bg-blue-50 dark:bg-blue-950/20">
          <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
          <AlertTitle className="text-blue-800 dark:text-blue-400">Issuing leaving certificates for graduates…</AlertTitle>
        </Alert>
      )}

      <Tabs defaultValue="run">
        <TabsList>
          <TabsTrigger value="run" className="gap-2">
            <TrendingUp className="w-4 h-4" /> Run Promotion
          </TabsTrigger>
          <TabsTrigger value="history" className="gap-2">
            <History className="w-4 h-4" /> History
          </TabsTrigger>
        </TabsList>

        {/* ── RUN PROMOTION TAB ── */}
        <TabsContent value="run" className="space-y-5 mt-5">

          {/* Setup warnings */}
          {!hasClassStructure && (
            <Alert variant="destructive">
              <AlertTriangle className="w-4 h-4" />
              <AlertTitle>Class Structure Not Configured</AlertTitle>
              <AlertDescription>
                Please configure your{" "}
                <a href="/admin/class-structure" className="underline font-medium">
                  Class Structure
                </a>{" "}
                before running promotion. The engine needs the ordered class list to determine
                the next class for each student.
              </AlertDescription>
            </Alert>
          )}

          {!hasSettings && hasClassStructure && (
            <Alert>
              <Info className="w-4 h-4" />
              <AlertTitle>Using Default Settings</AlertTitle>
              <AlertDescription>
                No promotion settings found — defaulting to 50% pass threshold, Final Average method.{" "}
                <a href="/admin/promotion-settings" className="underline font-medium">
                  Configure settings →
                </a>
              </AlertDescription>
            </Alert>
          )}

          {/* Controls row */}
          <Card>
            <CardContent className="pt-4 flex flex-wrap items-end gap-4">
              <div className="space-y-1.5">
                <Label>Academic Year</Label>
                <Select
                  value={selectedYear.toString()}
                  onValueChange={(v) => {
                    yearTouched.current = true;
                    setSelectedYear(parseInt(v));
                    setRows([]);
                    setLoaded(false);
                    setAcknowledged(false);
                  }}
                >
                  <SelectTrigger className="w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {yearOptions.map((y) => (
                      <SelectItem key={y} value={y.toString()}>
                        {y}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <Button
                onClick={() => previewMutation.mutate()}
                disabled={previewMutation.isPending || !hasClassStructure}
                variant="outline"
              >
                {previewMutation.isPending
                  ? <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  : <Search className="w-4 h-4 mr-2" />}
                Load Preview
              </Button>

              {loaded && rows.length > 0 && (
                <Button
                  onClick={() => setConfirmOpen(true)}
                  disabled={runMutation.isPending}
                  className="ml-auto"
                >
                  {runMutation.isPending
                    ? <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    : <CheckCircle2 className="w-4 h-4 mr-2" />}
                  Confirm & Run Promotion
                </Button>
              )}
            </CardContent>
          </Card>

          {/* Readiness checks */}
          {loaded && readiness && (
            blocking.length > 0 ? (
              <Alert variant="destructive">
                <AlertTriangle className="w-4 h-4" />
                <AlertTitle>Not ready to promote {selectedYear}</AlertTitle>
                <AlertDescription>
                  <ul className="list-disc pl-5 space-y-1 mt-1">
                    {blocking.map((b) => <li key={b.code}>{b.message}</li>)}
                  </ul>
                  <p className="mt-2">Fix these first. You can still proceed, but you will have to confirm it explicitly and it is recorded.</p>
                </AlertDescription>
              </Alert>
            ) : (
              <Alert>
                <CheckCircle2 className="w-4 h-4" />
                <AlertTitle>Ready</AlertTitle>
                <AlertDescription>All {selectedYear} exams are completed and every mark is verified.</AlertDescription>
              </Alert>
            )
          )}

          {/* Summary cards */}
          {loaded && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {[
                { label: "Total Students", value: summary.total, icon: <Users className="w-4 h-4" />, cls: "" },
                { label: "Promote", value: summary.promote, icon: <TrendingUp className="w-4 h-4" />, cls: "text-emerald-600 dark:text-emerald-400" },
                { label: "Repeat", value: summary.repeat, icon: <RefreshCw className="w-4 h-4" />, cls: "text-red-600 dark:text-red-400" },
                { label: "Graduate", value: summary.graduate, icon: <GraduationCap className="w-4 h-4" />, cls: "text-amber-600 dark:text-amber-400" },
                { label: "Other", value: summary.other, icon: <ArrowRight className="w-4 h-4" />, cls: "text-purple-600" },
                { label: "Overrides", value: summary.overrides, icon: <Shield className="w-4 h-4" />, cls: "text-blue-600" },
              ].map((s) => (
                <Card key={s.label} className="text-center">
                  <CardContent className="pt-4 pb-3">
                    <div className={`flex justify-center mb-1 ${s.cls || "text-muted-foreground"}`}>
                      {s.icon}
                    </div>
                    <div className={`text-2xl font-bold ${s.cls}`}>{s.value}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">{s.label}</div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          {/* Filters */}
          {loaded && rows.length > 0 && (
            <div className="flex flex-wrap gap-3 items-center">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Search name or admission no…"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-8 w-56"
                />
              </div>
              <Select value={filterDecision} onValueChange={setFilterDecision}>
                <SelectTrigger className="w-40">
                  <SelectValue placeholder="All decisions" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All decisions</SelectItem>
                  {Object.entries(DECISION_META).map(([k, v]) => (
                    <SelectItem key={k} value={k}>{v.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {classOptions.length > 1 && (
                <Select value={filterClass} onValueChange={setFilterClass}>
                  <SelectTrigger className="w-40">
                    <SelectValue placeholder="All classes" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All classes</SelectItem>
                    {classOptions.map((c) => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <span className="text-xs text-muted-foreground ml-auto">
                {displayRows.length} of {rows.length} students
              </span>
            </div>
          )}

          {/* Preview table */}
          {!loaded && !previewMutation.isPending && (
            <Card>
              <CardContent className="py-16 text-center text-muted-foreground">
                <TrendingUp className="w-10 h-10 mx-auto mb-3 opacity-30" />
                <p className="text-sm">Select an academic year and click <strong>Load Preview</strong> to see promotion suggestions.</p>
              </CardContent>
            </Card>
          )}

          {previewMutation.isPending && (
            <div className="h-48 grid place-items-center">
              <div className="text-center space-y-3">
                <Loader2 className="w-8 h-8 animate-spin mx-auto text-primary" />
                <p className="text-sm text-muted-foreground">Calculating promotion decisions…</p>
              </div>
            </div>
          )}

          {loaded && rows.length === 0 && (
            <Card>
              <CardContent className="py-12 text-center text-muted-foreground text-sm">
                No active students found for {selectedYear}.
              </CardContent>
            </Card>
          )}

          {loaded && rows.length > 0 && (
            <Card>
              <CardHeader className="pb-0">
                <CardTitle className="text-base">Promotion Preview — {selectedYear}</CardTitle>
                <CardDescription>
                  Review and adjust decisions before confirming. Click <strong>Override</strong> to change any outcome.
                  Every change is logged.
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-4">
                <div className="rounded-md border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead
                          className="cursor-pointer select-none whitespace-nowrap"
                          onClick={() => toggleSort("name")}
                        >
                          Student <SortIcon field="name" />
                        </TableHead>
                        <TableHead
                          className="cursor-pointer select-none whitespace-nowrap"
                          onClick={() => toggleSort("class")}
                        >
                          Current Class <SortIcon field="class" />
                        </TableHead>
                        <TableHead className="whitespace-nowrap">Next Class</TableHead>
                        <TableHead
                          className="cursor-pointer select-none whitespace-nowrap"
                          onClick={() => toggleSort("avg")}
                        >
                          Final Avg <SortIcon field="avg" />
                        </TableHead>
                        <TableHead className="whitespace-nowrap">Threshold</TableHead>
                        <TableHead
                          className="cursor-pointer select-none whitespace-nowrap"
                          onClick={() => toggleSort("decision")}
                        >
                          Decision <SortIcon field="decision" />
                        </TableHead>
                        <TableHead>Override</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {displayRows.map((row) => (
                        <TableRow
                          key={row.student_id}
                          className={row.is_overridden ? "bg-blue-50/40 dark:bg-blue-950/20" : ""}
                        >
                          <TableCell>
                            <div className="font-medium text-sm">{row.student_name}</div>
                            <div className="text-xs text-muted-foreground font-mono">
                              {row.admission_no}
                            </div>
                          </TableCell>
                          <TableCell className="text-sm">{row.current_class_name}</TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {row.decision === "promote"
                              ? row.next_class_name ?? <span className="italic text-amber-500">No next class</span>
                              : row.decision === "graduate"
                              ? <span className="text-amber-600 dark:text-amber-400 font-medium">Graduate</span>
                              : <span className="text-muted-foreground/60">—</span>}
                          </TableCell>
                          <TableCell>
                            <span
                              className={
                                row.final_average >= row.pass_threshold
                                  ? "text-emerald-600 dark:text-emerald-400 font-semibold"
                                  : "text-red-600 dark:text-red-400 font-semibold"
                              }
                            >
                              {row.final_average}%
                            </span>
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {row.pass_threshold}%
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <DecisionBadge decision={row.decision} />
                              {row.is_overridden && (
                                <Badge variant="outline" className="text-[10px] text-blue-600 border-blue-300">
                                  Overridden
                                </Badge>
                              )}
                            </div>
                            {row.override_reason && (
                              <div className="text-xs text-muted-foreground mt-0.5 max-w-[200px] truncate">
                                {row.override_reason}
                              </div>
                            )}
                          </TableCell>
                          <TableCell>
                            {settings?.manual_override_allowed !== false && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 gap-1.5 text-xs"
                                onClick={() => {
                                  setOverrideTarget(row);
                                  setOverrideDecision(row.decision);
                                  setOverrideReason(row.override_reason ?? "");
                                }}
                              >
                                <Edit2 className="w-3 h-3" />
                                Override
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* ── HISTORY TAB ── */}
        <TabsContent value="history" className="space-y-5 mt-5">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <History className="w-4 h-4" />
                Promotion History
              </CardTitle>
              <CardDescription>
                Permanent record of all promotion decisions. Exam results and historical records
                are never altered.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {historyLoading ? (
                <div className="h-40 grid place-items-center">
                  <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                </div>
              ) : history.length === 0 ? (
                <div className="py-12 text-center text-sm text-muted-foreground">
                  <FileText className="w-8 h-8 mx-auto mb-3 opacity-30" />
                  No promotion history yet. Run the first promotion above.
                </div>
              ) : (
                <div className="rounded-md border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Student</TableHead>
                        <TableHead>Year</TableHead>
                        <TableHead>From Class</TableHead>
                        <TableHead>To Class</TableHead>
                        <TableHead>Avg</TableHead>
                        <TableHead>Threshold</TableHead>
                        <TableHead>Decision</TableHead>
                        <TableHead>Method</TableHead>
                        <TableHead>Date</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {history.map((h: any) => (
                        <TableRow key={h.id}>
                          <TableCell>
                            <div className="font-medium text-sm">
                              {h.students
                                ? `${h.students.first_name} ${h.students.last_name}`
                                : "—"}
                            </div>
                            <div className="text-xs font-mono text-muted-foreground">
                              {h.students?.admission_no}
                            </div>
                          </TableCell>
                          <TableCell className="text-sm">{h.from_academic_year}</TableCell>
                          <TableCell className="text-sm">{h.from_class_name}</TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {h.to_class_name ?? "—"}
                          </TableCell>
                          <TableCell className="text-sm font-semibold">
                            {h.final_average != null ? `${h.final_average}%` : "—"}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {h.promotion_threshold != null ? `${h.promotion_threshold}%` : "—"}
                          </TableCell>
                          <TableCell>
                            <DecisionBadge decision={h.decision as Decision} />
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="text-[10px]">
                              {h.is_automatic ? "Auto" : "Manual"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                            {h.finalised_at
                              ? format(new Date(h.finalised_at), "d MMM yyyy")
                              : "—"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* ── Override Dialog ── */}
      <Dialog open={!!overrideTarget} onOpenChange={(o) => !o && setOverrideTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Override Decision</DialogTitle>
            <DialogDescription>
              Change the promotion outcome for{" "}
              <strong>{overrideTarget?.student_name}</strong>. This override
              will be logged with your identity, timestamp, and reason.
            </DialogDescription>
          </DialogHeader>

          {overrideTarget && (
            <div className="space-y-4 py-2">
              <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-muted/30 text-sm">
                <div>
                  <div className="text-xs text-muted-foreground">Current class</div>
                  <div className="font-medium">{overrideTarget.current_class_name}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Final average</div>
                  <div className="font-medium">{overrideTarget.final_average}%</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Suggested</div>
                  <DecisionBadge decision={overrideTarget.suggested_decision} />
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Current</div>
                  <DecisionBadge decision={overrideTarget.decision} />
                </div>
              </div>

              <div className="space-y-2">
                <Label>New Decision</Label>
                <Select
                  value={overrideDecision}
                  onValueChange={(v) => setOverrideDecision(v as Decision)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(DECISION_META).map(([k, v]) => (
                      <SelectItem key={k} value={k}>{v.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>
                  Reason <span className="text-destructive">*</span>
                </Label>
                <Textarea
                  placeholder="Explain why this decision is being changed…"
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  rows={3}
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setOverrideTarget(null)}>
              Cancel
            </Button>
            <Button
              onClick={applyOverride}
              disabled={!overrideReason.trim()}
            >
              Apply Override
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Final Confirmation Dialog ── */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
              Confirm Year Promotion — {selectedYear}
            </DialogTitle>
            <DialogDescription>
              This action is <strong>irreversible</strong>. All decisions will be applied,
              students will be moved to their new classes, and the history will be permanently recorded.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800">
                <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{summary.promote}</div>
                <div className="text-xs text-muted-foreground">Promoted</div>
              </div>
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-800">
                <div className="text-2xl font-bold text-red-600 dark:text-red-400">{summary.repeat}</div>
                <div className="text-xs text-muted-foreground">Repeat</div>
              </div>
              <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800">
                <div className="text-2xl font-bold text-amber-600 dark:text-amber-400">{summary.graduate}</div>
                <div className="text-xs text-muted-foreground">Graduate</div>
              </div>
            </div>

            {summary.overrides > 0 && (
              <div className="flex items-center gap-2 text-sm text-blue-700 dark:text-blue-300 p-3 rounded-lg bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800">
                <Shield className="w-4 h-4 shrink-0" />
                {summary.overrides} manual override{summary.overrides > 1 ? "s" : ""} included and will be logged.
              </div>
            )}

            {blocking.length > 0 && (
              <label className="flex items-start gap-2 text-sm p-3 rounded-lg bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-800 cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={acknowledged}
                  onChange={(e) => setAcknowledged(e.target.checked)}
                />
                <span>
                  I understand {blocking.length} readiness check{blocking.length > 1 ? "s have" : " has"} failed
                  (see the red box on the page) and I want to promote anyway. This is recorded.
                </span>
              </label>
            )}

            <div className="flex items-start gap-2 text-sm text-muted-foreground p-3 rounded-lg bg-muted/40 border">
              <Clock className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                The entire operation runs in a single database transaction.
                If any error occurs, all changes will be rolled back automatically.
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => runMutation.mutate()}
              disabled={runMutation.isPending || (blocking.length > 0 && !acknowledged)}
            >
              {runMutation.isPending
                ? <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                : <CheckCircle2 className="w-4 h-4 mr-2" />}
              Confirm Promotion
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <NextYearSetupCard schoolId={schoolId} year={selectedYear} />
    </div>
  );
}

// Inline Info icon used in Alert above
/** After promotion: shows, per class, what the new year still needs (subjects, fees, electives). */
function NextYearSetupCard({ schoolId, year }: { schoolId: string | null | undefined; year: number }) {
  const { data, isFetching, refetch, error, isFetched } = useQuery({
    queryKey: ["promotion-followup", schoolId, year],
    enabled: false,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("promotion_followup", { p_school_id: schoolId, p_year: year });
      if (error) throw error;
      return (data ?? []) as {
        class_id: string; class_name: string; active_students: number; class_subjects: number;
        fee_components_next_year: number; elective_groups: number; students_without_next_year_electives: number;
      }[];
    },
  });
  const rows = data ?? [];
  const gaps = rows.filter((r) => r.active_students > 0 && (
    r.class_subjects === 0 || r.fee_components_next_year === 0 || r.students_without_next_year_electives > 0));
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Next-year setup check</CardTitle>
        <CardDescription>
          Run this after promotion. Lists classes that still have no subjects, no {year + 1} fee components,
          or students without {year + 1} elective choices.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Button variant="outline" size="sm" disabled={!schoolId || isFetching} onClick={() => refetch()}>
          {isFetching ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-2" />}
          Check {year + 1} setup
        </Button>
        {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}
        {isFetched && !error && (rows.length === 0
          ? <p className="text-sm text-muted-foreground">No classes found, or you are not allowed to run promotion.</p>
          : (
            <>
              <p className="text-sm">
                {gaps.length === 0 ? "Every class with students has subjects, fees and electives set up." : `${gaps.length} class(es) need attention.`}
              </p>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Class</TableHead><TableHead className="text-right">Students</TableHead>
                    <TableHead className="text-right">Subjects</TableHead>
                    <TableHead className="text-right">{year + 1} fee items</TableHead>
                    <TableHead className="text-right">Without electives</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.filter((r) => r.active_students > 0).map((r) => (
                    <TableRow key={r.class_id}>
                      <TableCell className="font-medium">{r.class_name}</TableCell>
                      <TableCell className="text-right">{r.active_students}</TableCell>
                      <TableCell className={`text-right ${r.class_subjects === 0 ? "text-destructive font-semibold" : ""}`}>{r.class_subjects}</TableCell>
                      <TableCell className={`text-right ${r.fee_components_next_year === 0 ? "text-destructive font-semibold" : ""}`}>{r.fee_components_next_year}</TableCell>
                      <TableCell className={`text-right ${r.students_without_next_year_electives > 0 ? "text-destructive font-semibold" : ""}`}>
                        {r.elective_groups === 0 ? "—" : r.students_without_next_year_electives}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </>
          ))}
      </CardContent>
    </Card>
  );
}

function Info({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
  );
}
