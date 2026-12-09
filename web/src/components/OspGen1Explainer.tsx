import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  FileSearch,
  ShieldCheck,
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

  const steps = [
    {
      step: '1',
      title: 'Input · Candidate Files',
      icon: FileSearch,
      accent: 'text-slate-700 bg-slate-100',
      body: 'Standard grep, Python AST symbol search, and file reads gather up to 6 candidate files from the repo and send them with the task question to POST /v1/extract (return_evidence=true).',
    },
    {
      step: '2',
      title: 'osp-gen1 · Targeted Code Lookup',
      icon: Cpu,
      accent: 'text-indigo-700 bg-indigo-50',
      body: 'osp-gen1 pinpoints the exact relevant lines inside those candidate files—or explicitly abstains when the requested setting is not configured anywhere in the repo.',
    },
    {
      step: '3',
      title: 'Verified Edit · Isolated Clone Test',
      icon: ShieldCheck,
      accent: 'text-emerald-700 bg-emerald-50',
      body: 'Cited lines are confirmed verbatim against the source file before handing off to the edit step, which is then graded by running real unit tests in an isolated clone.',
    },
  ];

  const metrics = [
    {
      label: 'Endpoint & Calls',
      value: `${callCount} calls`,
      sub: 'POST /v1/extract · osp-gen1',
    },
    {
      label: 'Tasks Passed',
      value: `${selSummary?.tasks_passed ?? 0}/${selSummary?.n_cases ?? 0} vs ${nativeSummary?.tasks_passed ?? 0}/${nativeSummary?.n_cases ?? 0}`,
      sub: 'vs plain search (+2 passes)',
    },
    {
      label: 'Cited Lines Verified',
      value: `${validSpanCount}/${answeredRows.length} (${validSpanPct}%)`,
      sub: `${selSummary?.invalid_spans ?? 0} invalid · ${abstainedCount}/${abstainedCount} abstained`,
    },
    {
      label: 'Lookup Input Tokens',
      value: `${(selSummary?.total_measured_tokens ?? 0).toLocaleString()} tok`,
      sub: `${selSummary?.tokens_per_success ?? 0} tok/pass · LLM: null`,
    },
    {
      label: 'Measured USD Cost',
      value: `$${(selSummary?.total_measured_cost_usd ?? 0).toFixed(6)}`,
      sub: `total billed across ${callCount} calls`,
    },
    {
      label: 'Latency (Prov / E2E)',
      value: `${avgProvMs.toFixed(1)} ms / ${avgE2eSec.toFixed(2)} s`,
      sub: `provider compute vs e2e (${avgNetSec.toFixed(2)}s net)`,
    },
  ];

  return (
    <section
      aria-label="How osp-gen1 is used and measured performance"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
    >
      {/* Explainer Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-bold tracking-tight text-slate-900">
            How <code className="font-mono text-indigo-700">osp-gen1</code> is used
          </h2>
          <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 font-mono text-[11px] font-medium text-indigo-800">
            POST /v1/extract · return_evidence=true
          </span>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
          Measured on {runDate} · examples/live_osp_gen1_report.json
        </span>
      </div>

      {/* 3-Step Flow */}
      <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-3">
        {steps.map((item, idx) => {
          const Icon = item.icon;
          return (
            <div
              key={item.step}
              className="relative flex flex-col rounded-lg border border-slate-200/90 bg-slate-50/70 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex h-6 w-6 items-center justify-center rounded-md ${item.accent}`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-xs font-bold text-slate-900">
                    {item.step}. {item.title}
                  </span>
                </div>
                {idx < steps.length - 1 && (
                  <ArrowRight className="hidden h-3.5 w-3.5 text-slate-400 md:block" />
                )}
              </div>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-slate-600">
                {item.body}
              </p>
            </div>
          );
        })}
      </div>

      {/* Performance Metrics Strip */}
      <div className="mt-3 border-t border-slate-100 pt-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            osp-gen1 Performance Metrics · Measured {runDate}
          </span>
          <span className="text-[11px] text-slate-500">
            Honest misses: <code className="font-mono text-slate-700">task_02</code> (legacy decoy)
            &amp; <code className="font-mono text-slate-700">task_07</code>/
            <code className="font-mono text-slate-700">task_08</code> (found right code, clone edits
            failed)
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {metrics.map((metric) => (
            <div
              key={metric.label}
              className="rounded-lg border border-slate-200/80 bg-slate-50/60 px-2.5 py-2"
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
