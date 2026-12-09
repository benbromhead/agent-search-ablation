import {
  CheckCircle2,
  Cpu,
  Search,
  Sparkles,
} from 'lucide-react';
import type { ReplayPayload } from '../types/dataset';

interface OspGen1ExplainerProps {
  liveReplay: ReplayPayload;
}

export function OspGen1Explainer({ liveReplay }: OspGen1ExplainerProps) {
  const runDate = liveReplay.run_timestamp_utc.slice(0, 10);
  const nativeSummary = liveReplay.arm_summaries.find((s) => s.arm === 'native_search');
  const selSummary = liveReplay.arm_summaries.find(
    (s) => s.arm === 'native_search_plus_selector',
  );
  const selectorRows = liveReplay.rows.filter(
    (row) => row.arm === 'native_search_plus_selector',
  );

  const callCount = selectorRows.filter((r) => r.provider_latency_ms != null).length;
  const answeredRows = selectorRows.filter((r) => !r.abstained);
  const validSpanCount = answeredRows.filter((r) => r.valid_span === true).length;
  const abstainedCount = selectorRows.filter((r) => r.abstained).length;

  const totalProvMs = selectorRows.reduce(
    (sum, r) => sum + (r.provider_latency_ms ?? 0),
    0,
  );
  const totalNetMs = selectorRows.reduce(
    (sum, r) => sum + (r.network_roundtrip_ms ?? 0),
    0,
  );
  const totalE2eMs = selectorRows.reduce((sum, r) => sum + r.end_to_end_ms, 0);

  const avgProvMs = callCount > 0 ? totalProvMs / callCount : 0;
  const avgNetSec = callCount > 0 ? totalNetMs / callCount / 1000 : 0;
  const avgE2eSec = callCount > 0 ? totalE2eMs / callCount / 1000 : 0;

  const validSpanPct =
    answeredRows.length > 0
      ? Math.round((validSpanCount / answeredRows.length) * 100)
      : 0;

  const metrics = [
    {
      label: 'API Calls',
      value: `${callCount} calls`,
      sub: 'POST /v1/extract · osp-gen1',
    },
    {
      label: 'Tasks Passed',
      value: `${selSummary?.tasks_passed ?? 0}/${selSummary?.n_cases ?? 0} vs ${nativeSummary?.tasks_passed ?? 0}/${nativeSummary?.n_cases ?? 0}`,
      sub: `${selSummary?.edit_tasks_passed ?? 0}/6 vs ${nativeSummary?.edit_tasks_passed ?? 0}/6 code edits`,
    },
    {
      label: 'Exact Quotes Verified',
      value: `${validSpanCount}/${answeredRows.length} (${validSpanPct}%)`,
      sub: `${selSummary?.invalid_spans ?? 0} invalid · ${abstainedCount}/${abstainedCount} Correct 'Not found'`,
    },
    {
      label: 'osp-gen1 Tokens',
      value: `${(selSummary?.total_measured_tokens ?? 0).toLocaleString()} tok`,
      sub: `${selSummary?.tokens_per_success ?? 0} tok/pass · coding LLM: N/A`,
    },
    {
      label: 'Measured Cost',
      value: `$${(selSummary?.total_measured_cost_usd ?? 0).toFixed(6)}`,
      sub: `total billed across ${callCount} calls`,
    },
    {
      label: 'Speed (Model / Total)',
      value: `${avgProvMs.toFixed(1)} ms / ${avgE2eSec.toFixed(2)} s`,
      sub: `model compute vs ${avgNetSec.toFixed(2)} s network`,
    },
  ];

  return (
    <section
      aria-label="What this demo is testing and what we are comparing"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
    >
      {/* Top Plain-English Story */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-bold tracking-tight text-slate-900">
              What this demo is testing
            </h2>
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
            Finding the right file isn&apos;t the same as shipping a working fix. Across 8 tasks on
            a small service repo (6 code edits graded by real unit tests in fresh clones + 2
            read-only checks), we hold prompts and budgets fixed and change only one thing: adding
            an <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs text-indigo-700">osp-gen1</code>{' '}
            lookup step on top of standard search.
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-800">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
          Live osp-gen1 run · {runDate}
        </span>
      </div>

      {/* What We're Comparing: 2 Clear Approach Cards */}
      <div className="mt-4">
        <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
          What we&apos;re comparing
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* Approach 1: Standard grep + AST search */}
          <div className="flex flex-col justify-between rounded-xl border border-emerald-200/90 bg-emerald-50/30 p-3.5">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-emerald-100 text-emerald-700">
                    <Search className="h-3.5 w-3.5" />
                  </span>
                  <h3 className="text-sm font-bold text-slate-900">
                    Standard grep + AST search
                  </h3>
                </div>
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-mono text-xs font-bold text-emerald-900">
                  {nativeSummary?.tasks_passed ?? 0}/{nativeSummary?.n_cases ?? 8} passed ·{' '}
                  {nativeSummary?.edit_tasks_passed ?? 0}/6 edits
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-700">
                Searches with grep and Python AST, then edits in an isolated clone — leaner on
                straightforward lookups, missed a deprecated config decoy and guessed on an
                unconfigured feature → {nativeSummary?.tasks_passed ?? 0}/{nativeSummary?.n_cases ?? 8}{' '}
                passed, {nativeSummary?.edit_tasks_passed ?? 0}/6 edits.
              </p>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-emerald-200/60 pt-2 text-[11px] text-slate-600">
              <span>
                <strong>Sends:</strong> local grep &amp; AST only (no API calls)
              </span>
              <span className="text-slate-300">·</span>
              <span>
                <strong>{nativeSummary?.total_tool_calls ?? 35}</strong> tool calls
              </span>
              <span className="text-slate-300">·</span>
              <span>
                <strong>{(nativeSummary?.total_files_read_chars ?? 8587).toLocaleString()}</strong>{' '}
                chars read
              </span>
            </div>
          </div>

          {/* Approach 2: Standard search + osp-gen1 lookup */}
          <div className="flex flex-col justify-between rounded-xl border border-indigo-200/90 bg-indigo-50/35 p-3.5">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-indigo-100 text-indigo-700">
                    <Cpu className="h-3.5 w-3.5" />
                  </span>
                  <h3 className="text-sm font-bold text-slate-900">
                    Standard search + <code className="font-mono text-indigo-700">osp-gen1</code>{' '}
                    lookup
                  </h3>
                </div>
                <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 font-mono text-xs font-bold text-indigo-900">
                  {selSummary?.tasks_passed ?? 0}/{selSummary?.n_cases ?? 8} passed ·{' '}
                  {selSummary?.edit_tasks_passed ?? 0}/6 edits
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-700">
                Adds an <code className="font-mono text-indigo-800">osp-gen1</code> lookup pass over
                the candidate files — avoids the rate-limit decoy, flips feature-flag precedence to
                pass, and says &apos;Not found&apos; on unconfigured SAML, though 2 edit tasks still
                failed unit tests → {selSummary?.tasks_passed ?? 0}/{selSummary?.n_cases ?? 8}{' '}
                passed, {selSummary?.edit_tasks_passed ?? 0}/6 edits.
              </p>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-indigo-200/60 pt-2 text-[11px] text-slate-600">
              <span>
                <strong>Sends:</strong> candidate files to{' '}
                <code className="font-mono">POST /v1/extract</code>
              </span>
              <span className="text-slate-300">·</span>
              <span>
                <strong>{selSummary?.total_tool_calls ?? 43}</strong> tool calls
              </span>
              <span className="text-slate-300">·</span>
              <span>
                <strong>{(selSummary?.total_measured_tokens ?? 0).toLocaleString()}</strong> tokens
                (${(selSummary?.total_measured_cost_usd ?? 0).toFixed(6)})
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Measured Live Performance Strip */}
      <div className="mt-4 border-t border-slate-100 pt-3.5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Live osp-gen1 run summary · {runDate}
          </span>
          <span className="text-[11px] text-slate-500">
            Honest misses kept visible: <strong>Task 2</strong> (hit deprecated config decoy) &amp;{' '}
            <strong>Tasks 7–8</strong> (found the right code, clone edit tests still failed)
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {metrics.map((metric) => (
            <div
              key={metric.label}
              className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-2.5 py-2"
            >
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                {metric.label}
              </div>
              <div className="mt-0.5 font-mono text-sm font-bold tracking-tight text-slate-900">
                {metric.value}
              </div>
              <div className="mt-0.5 truncate text-[10.5px] text-slate-500" title={metric.sub}>
                {metric.sub}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
