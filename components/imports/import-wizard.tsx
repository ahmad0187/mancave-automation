"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { CheckCircle2, FileSpreadsheet, UploadCloud, ArrowRight, ArrowLeft, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox, Field, Input, Label, NativeSelect } from "@/components/ui/input";
import { Alert, Progress } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { api, ClientApiError } from "@/lib/client/api";
import { cn } from "@/lib/utils";

const FIELDS = [
  ["first_name", "First name"],
  ["last_name", "Last name"],
  ["full_name", "Full name"],
  ["phone", "Phone number"],
  ["whatsapp_number", "WhatsApp number"],
  ["email", "Email address"],
  ["country", "Country"],
  ["city", "City"],
  ["tags", "Tags (comma-separated)"],
  ["status", "Customer status"],
  ["whatsapp_consent", "WhatsApp consent (yes/no)"],
  ["email_consent", "Email consent (yes/no)"],
  ["consent_date", "Consent date"],
  ["consent_source", "Consent source"],
] as const;

type Upload = { id: number; headers: string[]; preview: string[][]; totalRows: number; mapping: Record<string, number>; fileName?: string };
type Summary = { total: number; create: number; update: number; duplicate: number; invalid: number; issues: { row: number; type: string; message: string }[] };
type Results = { total_rows: number; created_count: number; updated_count: number; skipped_count: number; invalid_count: number; failed_count: number };

const STEPS = ["Upload", "Map columns", "Review", "Import"];

export function ImportWizard({ initial, countries, defaultCountry, resume }: { initial?: Upload; countries: { code: string; name: string }[]; defaultCountry: string; resume?: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState(resume ? 3 : initial ? 1 : 0);
  const [upload, setUpload] = useState<Upload | null>(initial ?? null);
  const [mapping, setMapping] = useState<Record<string, number | null>>(initial?.mapping ?? {});
  const [opts, setOpts] = useState({
    duplicateStrategy: "skip",
    defaultCountry,
    defaultStatus: "active",
    whatsappConsent: "none",
    emailConsent: "none",
    consentSource: "",
    consentAttestation: false,
    addTags: "",
  });
  const [summary, setSummary] = useState<Summary | null>(null);
  const [progress, setProgress] = useState<{ processed: number; total: number } | null>(null);
  const [results, setResults] = useState<Results | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const fileRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);

  async function doUpload(file: File) {
    setError(null);
    if (file.size > 10 * 1024 * 1024) return setError("The file is larger than 10 MB. Split it into smaller files.");
    if (!/\.(csv|xlsx|xls|txt)$/i.test(file.name)) return setError("Choose a .csv, .xls or .xlsx file.");
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await api<Upload>("/api/imports", { form });
      setUpload({ ...res, fileName: file.name });
      setMapping(res.mapping);
      setStep(1);
      router.replace(`/imports/${res.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const payload = () => ({
    mapping,
    options: { ...opts, defaultCountry: opts.defaultCountry || "", addTags: opts.addTags.split(",").map((t) => t.trim()).filter(Boolean) },
  });

  async function analyze() {
    if (!upload) return;
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const s = await api<Summary>(`/api/imports/${upload.id}/analyze`, { body: payload() });
      setSummary(s);
      setStep(2);
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof ClientApiError) setFieldErrors(e.fields ?? {});
    } finally {
      setBusy(false);
    }
  }

  async function runImport() {
    if (!upload) return;
    setStep(3);
    setBusy(true);
    setError(null);
    try {
      for (let i = 0; i < 1000; i++) {
        const r = await api<{ done: boolean; processed: number; total?: number; results?: Results }>(`/api/imports/${upload.id}/commit`, { method: "POST" });
        setProgress({ processed: r.processed, total: r.total ?? upload.totalRows });
        if (r.done) {
          setResults(r.results ?? null);
          toast.success("Import finished");
          router.refresh();
          break;
        }
      }
    } catch (e) {
      setError(`${(e as Error).message} — you can retry; rows already imported will not be imported twice.`);
    } finally {
      setBusy(false);
    }
  }

  const usedCols = new Set(Object.values(mapping).filter((v) => v !== null && v !== undefined));
  const hasContact = ["email", "phone", "whatsapp_number"].some((f) => mapping[f] !== undefined && mapping[f] !== null);

  return (
    <div className="space-y-6">
      <ol className="flex flex-wrap gap-2 text-sm">
        {STEPS.map((s, i) => (
          <li key={s} className={cn("flex items-center gap-2 rounded-full border px-3 py-1", i === step ? "border-primary bg-primary/10 text-primary" : i < step ? "text-foreground" : "text-muted-foreground")}>
            <span className={cn("flex size-5 items-center justify-center rounded-full text-xs", i < step ? "bg-success text-white" : "bg-muted")}>{i < step ? "✓" : i + 1}</span>
            {s}
          </li>
        ))}
      </ol>
      {error && <Alert tone="error">{error}</Alert>}

      {step === 0 && (
        <Card>
          <CardContent className="p-6">
            <div
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) doUpload(f); }}
              className={cn("flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-12 text-center transition-colors", drag ? "border-primary bg-primary/5" : "border-border")}
            >
              <UploadCloud className="size-10 text-primary" />
              <div>
                <p className="font-medium">Drop a CSV or Excel file here</p>
                <p className="text-sm text-muted-foreground">.csv, .xls or .xlsx · up to 10 MB and 20,000 rows · first row must contain column names</p>
              </div>
              <input ref={fileRef} type="file" accept=".csv,.xls,.xlsx,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={(e) => e.target.files?.[0] && doUpload(e.target.files[0])} />
              <Button onClick={() => fileRef.current?.click()} loading={busy}>
                <FileSpreadsheet /> Choose file
              </Button>
            </div>
            <p className="mt-4 text-xs text-muted-foreground">Tip: include columns for WhatsApp and email consent (yes/no) and where consent was collected. Phone numbers without a country code use the row’s country or the default country.</p>
          </CardContent>
        </Card>
      )}

      {step === 1 && upload && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Preview — first {Math.min(20, upload.preview.length)} of {upload.totalRows.toLocaleString()} rows</CardTitle>
              <CardDescription>{upload.fileName}</CardDescription>
            </CardHeader>
            <div className="max-h-80 overflow-auto border-t">
              <Table>
                <THead>
                  <TR>
                    <TH>#</TH>
                    {upload.headers.map((h, i) => <TH key={i} className={usedCols.has(i) ? "text-primary" : ""}>{h}</TH>)}
                  </TR>
                </THead>
                <TBody>
                  {upload.preview.map((r, ri) => (
                    <TR key={ri}>
                      <TD className="text-xs text-muted-foreground">{ri + 2}</TD>
                      {r.map((c, ci) => <TD key={ci} className="max-w-48 truncate text-xs">{c}</TD>)}
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          </Card>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Map columns</CardTitle>
                <CardDescription>Match each customer field to a column in your file. We pre-filled likely matches.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3">
                {FIELDS.map(([key, label]) => (
                  <div key={key} className="grid grid-cols-[170px_1fr] items-center gap-3">
                    <span className="text-sm">{label}</span>
                    <NativeSelect value={mapping[key] ?? ""} onChange={(e) => setMapping((m) => ({ ...m, [key]: e.target.value === "" ? null : Number(e.target.value) }))}>
                      <option value="">— Don’t import —</option>
                      {upload.headers.map((h, i) => <option key={i} value={i}>{h}</option>)}
                    </NativeSelect>
                  </div>
                ))}
                {!hasContact && <Alert tone="warning">Map at least one of email, phone, or WhatsApp number.</Alert>}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Import options</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4">
                <Field label="When a customer already exists (same email or WhatsApp number)">
                  <NativeSelect value={opts.duplicateStrategy} onChange={(e) => setOpts({ ...opts, duplicateStrategy: e.target.value })}>
                    <option value="skip">Skip the row (keep existing record)</option>
                    <option value="update">Update the existing customer with non-empty values</option>
                  </NativeSelect>
                </Field>
                <Field label="Default country for phone numbers" hint="Used when a row has no country and the number has no + prefix.">
                  <NativeSelect value={opts.defaultCountry} onChange={(e) => setOpts({ ...opts, defaultCountry: e.target.value })}>
                    <option value="">None — require international numbers</option>
                    {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                  </NativeSelect>
                </Field>
                <Field label="Default customer status">
                  <NativeSelect value={opts.defaultStatus} onChange={(e) => setOpts({ ...opts, defaultStatus: e.target.value })}>
                    <option value="lead">Lead</option>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                    <option value="vip">VIP</option>
                  </NativeSelect>
                </Field>
                <Field label="Add tags to every imported customer" hint="Comma-separated, e.g. Import Dec 2026">
                  <Input value={opts.addTags} onChange={(e) => setOpts({ ...opts, addTags: e.target.value })} />
                </Field>
                <div className="rounded-lg border p-4">
                  <p className="mb-3 text-sm font-medium">Marketing consent</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {(["whatsappConsent", "emailConsent"] as const).map((k) => (
                      <Field key={k} label={k === "whatsappConsent" ? "WhatsApp" : "Email"}>
                        <NativeSelect value={opts[k]} onChange={(e) => setOpts({ ...opts, [k]: e.target.value })}>
                          <option value="none">Don’t record consent</option>
                          <option value="from_column">Read from consent column</option>
                          <option value="all_granted">Everyone in this file consented</option>
                        </NativeSelect>
                      </Field>
                    ))}
                  </div>
                  {(opts.whatsappConsent !== "none" || opts.emailConsent !== "none") && (
                    <div className="mt-3 grid gap-3">
                      <Field label="Where was consent collected?" error={fieldErrors["options.consentSource"]} hint="Saved on every customer as the consent source.">
                        <Input value={opts.consentSource} onChange={(e) => setOpts({ ...opts, consentSource: e.target.value })} placeholder="e.g. Loyalty signup form at Gulberg store" />
                      </Field>
                      {(opts.whatsappConsent === "all_granted" || opts.emailConsent === "all_granted") && (
                        <Label className="items-start font-normal leading-snug">
                          <Checkbox className="mt-0.5" checked={opts.consentAttestation} onChange={(e) => setOpts({ ...opts, consentAttestation: e.target.checked })} />
                          I confirm every customer in this file explicitly agreed to receive marketing on the selected channel(s). A phone number or email address alone is not consent.
                        </Label>
                      )}
                      {fieldErrors["options.consentAttestation"] && <p className="text-xs text-destructive">{fieldErrors["options.consentAttestation"]}</p>}
                    </div>
                  )}
                  {opts.whatsappConsent === "none" && opts.emailConsent === "none" && (
                    <p className="mt-2 text-xs text-muted-foreground">Customers will be imported without marketing consent and won’t receive campaigns until consent is recorded.</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
          <div className="flex justify-end">
            <Button onClick={analyze} loading={busy} disabled={!hasContact}>
              Validate file <ArrowRight />
            </Button>
          </div>
        </>
      )}

      {step === 2 && summary && (
        <Card>
          <CardHeader>
            <CardTitle>Review before importing</CardTitle>
            <CardDescription>Nothing has been imported yet. Invalid rows are never imported; download the error report afterwards to fix them.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-5">
              {[
                ["Total rows", summary.total, "muted"],
                ["New customers", summary.create, "success"],
                ["Will update", summary.update, "default"],
                ["Duplicates skipped", summary.duplicate, "secondary"],
                ["Invalid rows", summary.invalid, "destructive"],
              ].map(([l, n, v]) => (
                <div key={l as string} className="rounded-lg border p-3">
                  <div className="text-xs text-muted-foreground">{l}</div>
                  <div className="text-xl font-semibold tabular-nums">{(n as number).toLocaleString()}</div>
                  <Badge variant={v as "muted"} className="mt-1">{l === "Invalid rows" ? "not imported" : l === "Duplicates skipped" ? "skipped" : "ok"}</Badge>
                </div>
              ))}
            </div>
            {summary.issues.length > 0 && (
              <div className="max-h-72 overflow-auto rounded-lg border">
                <Table>
                  <THead><TR><TH>Row</TH><TH>Type</TH><TH>Problem</TH></TR></THead>
                  <TBody>
                    {summary.issues.map((i) => (
                      <TR key={`${i.row}-${i.type}`}>
                        <TD className="tabular-nums">{i.row}</TD>
                        <TD><Badge variant={i.type === "invalid" ? "destructive" : "secondary"}>{i.type}</Badge></TD>
                        <TD className="text-xs">{i.message}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </div>
            )}
            {summary.issues.length >= 100 && <p className="text-xs text-muted-foreground">Showing the first 100 issues. The full list is in the error report after import.</p>}
            <div className="flex flex-wrap justify-between gap-2">
              <Button variant="outline" onClick={() => setStep(1)}><ArrowLeft /> Back to mapping</Button>
              <Button onClick={runImport} disabled={summary.create + summary.update === 0}>
                Import {(summary.create + summary.update).toLocaleString()} customer(s)
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {step === 3 && (
        <Card>
          <CardHeader>
            <CardTitle>{results ? "Import complete" : "Importing…"}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {progress && <Progress value={(progress.processed / Math.max(1, progress.total)) * 100} />}
            {progress && !results && <p className="text-sm text-muted-foreground">{progress.processed.toLocaleString()} of {progress.total.toLocaleString()} rows processed. Keep this page open.</p>}
            {!results && !busy && <Button onClick={runImport}>{error ? "Retry" : "Continue import"}</Button>}
            {results && upload && (
              <>
                <div className="flex items-center gap-2 text-success"><CheckCircle2 className="size-5" /> Finished</div>
                <ResultGrid r={results} />
                <div className="flex flex-wrap gap-2">
                  <Button asChild><Link href={`/customers?import=${upload.id}`}>View imported customers</Link></Button>
                  {results.invalid_count + results.failed_count + results.skipped_count > 0 && (
                    <Button variant="outline" asChild><a href={`/api/imports/${upload.id}/errors`}><Download /> Download error report</a></Button>
                  )}
                  <Button variant="ghost" asChild><Link href="/imports">All imports</Link></Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export function ResultGrid({ r }: { r: Results }) {
  const items: [string, number][] = [
    ["Total rows", r.total_rows],
    ["Imported (new)", r.created_count],
    ["Updated", r.updated_count],
    ["Skipped duplicates", r.skipped_count],
    ["Invalid", r.invalid_count],
    ["Failed", r.failed_count],
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {items.map(([l, n]) => (
        <div key={l} className="rounded-lg border p-3">
          <div className="text-xs text-muted-foreground">{l}</div>
          <div className="text-xl font-semibold tabular-nums">{Number(n).toLocaleString()}</div>
        </div>
      ))}
    </div>
  );
}
