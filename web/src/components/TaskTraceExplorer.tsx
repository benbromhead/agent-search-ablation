import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Code2,
  FileCode2,
  FileText,
  FlaskConical,
  Lock,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  splitLinesWithCodePointOffsets,
  verifyReceiptClientSide,
} from '../lib/searchAndReceipts';
import type {
  ArmName,
  AblationDataset,
  RepoFileRecord,
  TaskSpec,
  TraceRow,
} from '../types/dataset';

interface TaskTraceExplorerProps {
  dataset: AblationDataset;
  selectedCaseId: string;
  onSelectCase: (caseId: string) => void;
  externalFileRequest: { path: string; token: number } | null;
}

const ARMS: ArmName[] = ['native_search', 'native_search_plus_selector'];

const TASK_PILL_META: Record<string, { short: string; tag: string; tagClass: string }> = {
  task_01_unique_health_port: {
    short: 'T01',
    tag: 'Native Fewer Calls',
    tagClass: 'bg-emerald-100 text-emerald-800',
  },
  task_02_active_retry_cap: {
    short: 'T02',
    tag: 'Sel Wins (v2 vs v1)',
    tagClass: 'bg-indigo-100 text-indigo-800',
  },
  task_03_unicode_sla_budget: {
    short: 'T03',
    tag: 'Unicode SLA · Tie',
    tagClass: 'bg-emerald-100 text-emerald-800',
  },
  task_04_rate_limit_burst: {
    short: 'T04',
    tag: 'Native Wins Outright',
    tagClass: 'bg-emerald-200/80 text-emerald-950',
  },
  task_05_feature_flag_precedence: {
    short: 'T05',
    tag: 'Sel Wins (Branch)',
    tagClass: 'bg-indigo-100 text-indigo-800',
  },
  task_06_unconfigured_saml_issuer: {
    short: 'T06',
    tag: 'Sel Abstains',
    tagClass: 'bg-indigo-100 text-indigo-800',
  },
  task_07_cross_module_audit_trace: {
    short: 'T07',
    tag: 'Both Timeout',
    tagClass: 'bg-slate-200 text-slate-700',
  },
  task_08_webhook_hmac_rotation: {
    short: 'T08',
    tag: 'Right Evid · Fail Test',
    tagClass: 'bg-rose-100 text-rose-900',
  },
};

function getOutcomeBadge(row: TraceRow) {
  switch (row.outcome) {
    case 'correct_evidence':
      return {
        label: 'Correct Evidence · Passed',
        cls: 'bg-emerald-100 text-emerald-900 ring-1 ring-emerald-300',
        kind: 'pass' as const,
      };
    case 'correct_abstention':
      return {
        label: 'Correct Abstention · Passed',
        cls: 'bg-indigo-100 text-indigo-900 ring-1 ring-indigo-300',
        kind: 'pass' as const,
      };
    case 'wrong_evidence_valid_span':
      return {
        label: 'Wrong Evidence (Valid Slice)',
        cls: 'bg-amber-100 text-amber-950 ring-1 ring-amber-300',
        kind: 'warn' as const,
      };
    case 'failed_run':
      return {
        label: 'Right Evidence · Failed Unit Test',
        cls: 'bg-rose-100 text-rose-900 ring-1 ring-rose-300',
        kind: 'fail' as const,
      };
    case 'timeout':
      return {
        label: 'Timeout (5000 ms Budget)',
        cls: 'bg-slate-200 text-slate-800 ring-1 ring-slate-300',
        kind: 'timeout' as const,
      };
    default:
      return {
        label: row.outcome,
        cls: 'bg-slate-100 text-slate-800',
        kind: 'warn' as const,
      };
  }
}

interface LineSpanHighlight {
  arm: ArmName;
  start: number;
  end: number;
  lines: string;
}

function buildHighlightedLineSegments(
  lineText: string,
  lineStartCp: number,
  spans: LineSpanHighlight[],
): Array<{ text: string; arm: ArmName | 'both' | null }> {
  const cps = Array.from(lineText);
  if (cps.length === 0) {
    return [{ text: '', arm: null }];
  }

  const states: Array<ArmName | 'both' | null> = new Array(cps.length).fill(null);
  for (let i = 0; i < cps.length; i += 1) {
    const absCp = lineStartCp + i;
    let hasNative = false;
    let hasSel = false;
    for (const sp of spans) {
      if (absCp >= sp.start && absCp < sp.end) {
        if (sp.arm === 'native_search') hasNative = true;
        if (sp.arm === 'native_search_plus_selector') hasSel = true;
      }
    }
    states[i] = hasNative && hasSel ? 'both' : hasNative ? 'native_search' : hasSel ? 'native_search_plus_selector' : null;
  }

  const segs: Array<{ text: string; arm: ArmName | 'both' | null }> = [];
  let cur = states[0];
  let buf = cps[0];
  for (let i = 1; i < cps.length; i += 1) {
    if (states[i] === cur) {
      buf += cps[i];
    } else {
      segs.push({ text: buf, arm: cur });
      cur = states[i];
      buf = cps[i];
    }
  }
  segs.push({ text: buf, arm: cur });
  return segs;
}

export function TaskTraceExplorer({
  dataset,
  selectedCaseId,
  onSelectCase,
  externalFileRequest,
}: TaskTraceExplorerProps) {
  const { tasksManifest, goldLabels, promptTemplate, replay, repoFiles } = dataset;
  const [showPrompt, setShowPrompt] = useState(false);

  const filesByPath = useMemo(() => {
    const map = new Map<string, RepoFileRecord>();
    for (const f of repoFiles) {
      map.set(f.path, f);
    }
    return map;
  }, [repoFiles]);

  const selectedTask: TaskSpec =
    tasksManifest.tasks.find((t) => t.case_id === selectedCaseId) ?? tasksManifest.tasks[0];
  const goldCase = goldLabels.cases[selectedTask.case_id];

  const rowsByArm = useMemo(() => {
    const out = {} as Record<ArmName, TraceRow>;
    for (const row of replay.rows) {
      if (row.case_id === selectedTask.case_id) {
        out[row.arm] = row;
      }
    }
    return out;
  }, [replay.rows, selectedTask.case_id]);

  const defaultFileForTask =
    goldCase?.expected_path ??
    rowsByArm.native_search?.files_read[0] ??
    repoFiles[0]?.path ??
    'src/beacon/rate_limit.py';

  const [activeFilePath, setActiveFilePath] = useState<string>(defaultFileForTask);

  useEffect(() => {
    setActiveFilePath(defaultFileForTask);
  }, [selectedTask.case_id, defaultFileForTask]);

  useEffect(() => {
    if (externalFileRequest && filesByPath.has(externalFileRequest.path)) {
      setActiveFilePath(externalFileRequest.path);
    }
  }, [externalFileRequest, filesByPath]);

  const activeFile = filesByPath.get(activeFilePath) ?? repoFiles[0];
  const sourceLines = useMemo(
    () => splitLinesWithCodePointOffsets(activeFile?.text ?? ''),
    [activeFile],
  );

  const activeFileSpans = useMemo(() => {
    const spans: LineSpanHighlight[] = [];
    for (const arm of ARMS) {
      const row = rowsByArm[arm];
      for (const rec of row?.receipts ?? []) {
        if (rec.path === activeFilePath) {
          spans.push({
            arm,
            start: rec.start,
            end: rec.end,
            lines:
              rec.start_line === rec.end_line
                ? `L${rec.start_line}`
                : `L${rec.start_line}-L${rec.end_line}`,
          });
        }
      }
    }
    return spans;
  }, [rowsByArm, activeFilePath]);

  const taskFilesReadSet = useMemo(() => {
    const s = new Set<string>();
    for (const arm of ARMS) {
      for (const p of rowsByArm[arm]?.files_read ?? []) {
        s.add(p);
      }
    }
    return s;
  }, [rowsByArm]);

  return (
    <section
      aria-label="Interactive Per-Task Trace and Pinned Control Manifest Inspector"
      className="rounded-xl border border-slate-200 bg-white shadow-xs"
    >
      {/* Pinned Single-Variable Ablation Control Manifest Strip */}
      <div className="border-b border-slate-200 bg-slate-50/80 px-5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
              <Lock className="h-3 w-3" />
              Pinned Controls
            </span>
            <span className="font-mono text-[11px] text-slate-700">
              repo: <strong>{replay.repo.repo_id}@{replay.repo.commit}</strong>
            </span>
            <span className="text-slate-300">|</span>
            <span className="font-mono text-[11px] text-slate-700">
              prompt_sha256: <strong>{replay.ablation_contract.prompt_template_sha256.slice(0, 16)}…</strong>
            </span>
            <span className="text-slate-300">|</span>
            <span className="font-mono text-[11px] text-slate-700">
              budgets: <strong>12 calls · 5000 ms · 6 files</strong>
            </span>
            <span className="text-slate-300">|</span>
            <span className="rounded bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-800 ring-1 ring-indigo-200">
              varied: {replay.ablation_contract.varied_variable}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowPrompt((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
          >
            <FileText className="h-3 w-3" />
            {showPrompt ? 'Hide Prompt Template' : 'Inspect Prompt Template'}
          </button>
        </div>

        {showPrompt && (
          <pre className="mt-2.5 whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-3 font-mono text-[11px] leading-relaxed text-slate-700">
            <code>{promptTemplate}</code>
          </pre>
        )}
      </div>

      {/* 8-Task Selector Grid */}
      <div className="border-b border-slate-200 px-5 py-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">
            Paired Per-Task Trace &amp; Disposable-Clone Verdict Inspector (8 Tasks)
          </h2>
          <span className="font-mono text-[11px] text-slate-500">
            Select any task to compare receipts, clone unit tests, and exact code-point spans
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
          {tasksManifest.tasks.map((task) => {
            const meta = TASK_PILL_META[task.case_id] ?? {
              short: task.case_id.slice(0, 7),
              tag: task.kind,
              tagClass: 'bg-slate-100 text-slate-700',
            };
            const isSelected = task.case_id === selectedTask.case_id;
            return (
              <button
                key={task.case_id}
                type="button"
                onClick={() => onSelectCase(task.case_id)}
                className={`flex flex-col justify-between rounded-lg border p-2 text-left transition ${
                  isSelected
                    ? 'border-indigo-600 bg-indigo-50/40 shadow-xs ring-1 ring-indigo-400/60'
                    : 'border-slate-200 bg-white hover:border-indigo-300'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-xs font-bold text-slate-900">{meta.short}</span>
                  <span className="font-mono text-[9px] text-slate-400">
                    {task.kind.startsWith('read_only') ? 'READ' : 'EDIT'}
                  </span>
                </div>
                <div className="mt-1 line-clamp-2 text-[10px] leading-tight text-slate-600">
                  {task.title}
                </div>
                <span
                  className={`mt-1.5 inline-block truncate rounded px-1.5 py-0.5 text-[9px] font-semibold ${meta.tagClass}`}
                >
                  {meta.tag}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Task Specification Banner */}
      <div className="border-b border-slate-200 bg-slate-50/60 px-5 py-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-4xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold text-slate-900">
                {selectedTask.case_id}
              </span>
              <span className="rounded-full bg-slate-200/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                {selectedTask.kind}
              </span>
              {goldCase?.acceptance_test_name && (
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-mono text-[10px] font-medium text-indigo-800 ring-1 ring-indigo-200">
                  clone test: {goldCase.acceptance_test_name}
                </span>
              )}
            </div>
            <p className="mt-1 text-sm font-medium text-slate-900">{selectedTask.question}</p>
            <p className="mt-0.5 text-xs text-slate-600">
              <strong className="text-slate-800">Gold rubric:</strong>{' '}
              {goldCase?.expect_abstention
                ? 'Expects explicit abstention (SAML 2.0 is unconfigured; runbook only has a Q3 OIDC TODO note).'
                : `${goldCase?.expected_path} [${goldCase?.expected_start}, ${goldCase?.expected_end})`}
              {goldCase?.decoy_paths && goldCase.decoy_paths.length > 0 && (
                <span className="ml-2 text-amber-800">
                  · Decoys: <code className="font-mono">{goldCase.decoy_paths.join(', ')}</code>
                </span>
              )}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-[11px] text-slate-600">
            <div>terms: {selectedTask.search_terms.join(', ')}</div>
            <div>
              symbols:{' '}
              {selectedTask.symbol_queries.length > 0
                ? selectedTask.symbol_queries.join(', ')
                : '(none)'}
            </div>
          </div>
        </div>
      </div>

      {/* Paired Arm Comparison Cards */}
      <div className="border-b border-slate-200 p-5">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {ARMS.map((arm) => {
            const row = rowsByArm[arm];
            const badge = getOutcomeBadge(row);
            const firstReceipt = row.receipts[0];
            const receiptFile = firstReceipt ? filesByPath.get(firstReceipt.path) : undefined;
            const verification = firstReceipt
              ? verifyReceiptClientSide(firstReceipt, receiptFile)
              : null;

            return (
              <div
                key={arm}
                className={`flex flex-col justify-between rounded-xl border p-4 ${
                  arm === 'native_search'
                    ? 'border-emerald-200/90 bg-white'
                    : 'border-indigo-200/90 bg-white'
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-2.5 w-2.5 rounded-full ${
                          arm === 'native_search' ? 'bg-emerald-600' : 'bg-indigo-600'
                        }`}
                      />
                      <span className="font-mono text-xs font-bold text-slate-900">{arm}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                        {row.model}
                      </span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}
                    >
                      {badge.kind === 'pass' && <CheckCircle2 className="h-3 w-3" />}
                      {badge.kind === 'warn' && <AlertTriangle className="h-3 w-3" />}
                      {badge.kind === 'fail' && <XCircle className="h-3 w-3" />}
                      {badge.kind === 'timeout' && <Clock className="h-3 w-3" />}
                      {badge.label}
                    </span>
                  </div>

                  {/* Metrics Grid */}
                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2.5 font-mono text-[11px] text-slate-700 sm:grid-cols-4">
                    <div>
                      <div className="font-sans text-[10px] text-slate-400">right_evidence</div>
                      <div
                        className={`font-bold ${row.right_evidence ? 'text-emerald-700' : 'text-rose-700'}`}
                      >
                        {String(row.right_evidence)}
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[10px] text-slate-400">task_passed</div>
                      <div
                        className={`font-bold ${row.task_passed ? 'text-emerald-700' : 'text-rose-700'}`}
                      >
                        {String(row.task_passed)}
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[10px] text-slate-400">tool_calls</div>
                      <div className="font-bold text-slate-900">
                        {row.tool_calls}{' '}
                        <span className="font-normal text-slate-400">
                          ({row.files_read_chars}ch)
                        </span>
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[10px] text-slate-400">live tok/cost</div>
                      {row.selector_tokens != null ? (
                        <div className="font-semibold text-emerald-700">
                          {row.selector_tokens} tok · ${(row.measured_cost ?? 0).toFixed(6)}
                        </div>
                      ) : (
                        <div className="font-semibold text-slate-500">N/A (null)</div>
                      )}
                    </div>
                  </div>

                  {/* Evidence Receipt */}
                  <div className="mt-3">
                    {firstReceipt ? (
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                          <div className="flex flex-wrap items-center gap-1.5 font-mono">
                            <span className="font-semibold text-slate-900">
                              {firstReceipt.path}:L{firstReceipt.start_line}
                              {firstReceipt.end_line !== firstReceipt.start_line
                                ? `-L${firstReceipt.end_line}`
                                : ''}
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-700">
                              cp [{firstReceipt.start}, {firstReceipt.end})
                            </span>
                            {verification &&
                              (verification.byteDeltaStart !== 0 ||
                                verification.byteDeltaEnd !== 0) && (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                  utf8 [{verification.utf8StartByte}, {verification.utf8EndByte})
                                </span>
                              )}
                          </div>
                          {verification?.sliceExactMatch && verification.sha256Match && (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                              <ShieldCheck className="h-3 w-3" />
                              TS slice + SHA-256 verified
                            </span>
                          )}
                        </div>
                        <pre className="code-scroll max-h-36 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-slate-900/95 p-2.5 font-mono text-[10.5px] leading-relaxed text-slate-100">
                          <code>{firstReceipt.quoted_text}</code>
                        </pre>
                      </div>
                    ) : row.timed_out ? (
                      <div className="rounded-lg border border-slate-300 bg-slate-100/80 px-3 py-3 text-xs text-slate-700">
                        <strong>Timeout:</strong> {row.error_detail}
                      </div>
                    ) : (
                      <div className="rounded-lg border border-dashed border-indigo-300 bg-indigo-50/50 px-3 py-3 text-xs text-indigo-900">
                        Explicit abstention — zero evidence spans emitted.
                      </div>
                    )}
                  </div>

                  {/* Disposable-Clone Unit Test Verdict */}
                  {row.clone_test_result && (
                    <div
                      className={`mt-3 rounded-lg border px-3 py-2 text-xs ${
                        row.clone_test_result.passed
                          ? 'border-emerald-200 bg-emerald-50/50 text-emerald-950'
                          : 'border-rose-200 bg-rose-50/60 text-rose-950'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1 font-semibold">
                        <span className="inline-flex items-center gap-1">
                          <FlaskConical className="h-3.5 w-3.5" />
                          Disposable-Clone Test:{' '}
                          {row.clone_test_result.passed ? 'PASSED' : 'FAILED'}
                        </span>
                        <span className="font-mono text-[10px] opacity-80">
                          edited: {row.clone_test_result.edited_path} ·{' '}
                          {row.clone_test_result.exec_ms.toFixed(1)} ms
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-[11px] leading-snug">
                        {row.clone_test_result.summary}
                      </div>
                    </div>
                  )}
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                  <span>
                    files read: <code className="font-mono">{row.files_read.length}</code>
                  </span>
                  {firstReceipt && (
                    <button
                      type="button"
                      onClick={() => setActiveFilePath(firstReceipt.path)}
                      className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-800 hover:bg-indigo-100 hover:text-indigo-900"
                    >
                      <Code2 className="h-3 w-3" />
                      View {firstReceipt.path}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Synthetic Repo File List + Highlighted Code-Point Span Viewer */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
        {/* Left 4 cols: All 12 Synthetic Repo Files */}
        <div className="p-4 lg:col-span-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Synthetic Repo ({repoFiles.length} LF Files)
            </span>
            <span className="font-mono text-[10px] text-slate-400">
              {taskFilesReadSet.size} read in task
            </span>
          </div>
          <div className="code-scroll max-h-[380px] space-y-1 overflow-y-auto pr-1">
            {repoFiles.map((f) => {
              const isSelected = f.path === activeFilePath;
              const wasRead = taskFilesReadSet.has(f.path);
              const citedByNative = rowsByArm.native_search?.receipts.some(
                (r) => r.path === f.path,
              );
              const citedBySel = rowsByArm.native_search_plus_selector?.receipts.some(
                (r) => r.path === f.path,
              );

              return (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => setActiveFilePath(f.path)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left transition ${
                    isSelected
                      ? 'border-indigo-500 bg-indigo-50/50 ring-1 ring-indigo-300'
                      : wasRead
                        ? 'border-slate-200 bg-white hover:border-indigo-300'
                        : 'border-transparent bg-slate-50/70 text-slate-500 hover:border-slate-200 hover:bg-white'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <FileCode2
                      className={`h-3.5 w-3.5 shrink-0 ${
                        f.isLegacyDecoy
                          ? 'text-amber-600'
                          : wasRead
                            ? 'text-indigo-600'
                            : 'text-slate-400'
                      }`}
                    />
                    <span className="truncate font-mono text-[11px] font-medium text-slate-800">
                      {f.path}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {f.isLegacyDecoy && (
                      <span className="rounded bg-amber-100 px-1 py-0.5 text-[9px] font-bold text-amber-900">
                        DECOY
                      </span>
                    )}
                    {citedByNative && (
                      <span
                        title="Cited by native_search"
                        className="h-2 w-2 rounded-full bg-emerald-600"
                      />
                    )}
                    {citedBySel && (
                      <span
                        title="Cited by native_search_plus_selector"
                        className="h-2 w-2 rounded-full bg-indigo-600"
                      />
                    )}
                    <span className="font-mono text-[10px] text-slate-400">
                      {f.codePointLength}cp
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right 8 cols: Highlighted Code Viewer */}
        <div className="flex flex-col p-4 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-bold text-slate-900">
                  {activeFile?.path}
                </span>
                {activeFile?.isLegacyDecoy && (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                    DEPRECATED V1 DECOY
                  </span>
                )}
                {activeFile && activeFile.utf8ByteLength !== activeFile.codePointLength && (
                  <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-800">
                    {activeFile.codePointLength} cp / {activeFile.utf8ByteLength} UTF-8 B
                  </span>
                )}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                sha256: {activeFile?.sha256.slice(0, 24)}…
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {activeFileSpans.length > 0 ? (
                activeFileSpans.map((sp) => (
                  <span
                    key={`${sp.arm}-${sp.start}`}
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      sp.arm === 'native_search'
                        ? 'bg-emerald-100 text-emerald-950'
                        : 'bg-indigo-100 text-indigo-950'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        sp.arm === 'native_search' ? 'bg-emerald-600' : 'bg-indigo-600'
                      }`}
                    />
                    {sp.arm} {sp.lines} [{sp.start}, {sp.end})
                  </span>
                ))
              ) : (
                <span className="text-[11px] text-slate-400">
                  No receipt span cited on this file for {selectedTask.case_id}
                </span>
              )}
            </div>
          </div>

          <div className="code-scroll mt-2.5 max-h-[380px] flex-1 overflow-auto rounded-xl border border-slate-200 bg-slate-50/70 font-mono text-[11.5px] leading-5">
            <table className="w-full border-collapse">
              <tbody>
                {sourceLines.map((line) => {
                  const segs = buildHighlightedLineSegments(
                    line.text,
                    line.startCp,
                    activeFileSpans,
                  );
                  const hasHit = segs.some((s) => s.arm !== null);
                  return (
                    <tr
                      key={line.lineNumber}
                      className={hasHit ? 'bg-indigo-50/35' : 'hover:bg-slate-100/60'}
                    >
                      <td className="w-9 select-none border-r border-slate-200/80 px-2 py-0.5 text-right text-[10px] text-slate-400">
                        {line.lineNumber}
                      </td>
                      <td className="w-12 select-none border-r border-slate-200/60 px-2 py-0.5 text-right text-[10px] text-slate-400">
                        {line.startCp}
                      </td>
                      <td className="whitespace-pre px-3 py-0.5 text-slate-800">
                        {segs.map((seg, idx) =>
                          seg.arm ? (
                            <mark
                              key={idx}
                              className={`rounded-xs px-0.5 font-semibold ${
                                seg.arm === 'both'
                                  ? 'bg-teal-100 text-teal-950 ring-1 ring-teal-300'
                                  : seg.arm === 'native_search'
                                    ? 'bg-emerald-100 text-emerald-950'
                                    : 'bg-indigo-100 text-indigo-950'
                              }`}
                            >
                              {seg.text}
                            </mark>
                          ) : (
                            <span key={idx}>{seg.text}</span>
                          ),
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
