import { useMemo, useState } from 'react';
import { ABLATION_DATASET } from 'virtual:ablation-dataset';
import {
  AlertCircle,
  CheckCircle2,
  FlaskConical,
  GitCommitHorizontal,
  Scale,
  Terminal,
} from 'lucide-react';
import type { DatasetMode } from './types/dataset';
import { AblationChartsSection } from './components/AblationChartsSection';
import { LexicalSearchPlayground } from './components/LexicalSearchPlayground';
import { OspGen1Explainer } from './components/OspGen1Explainer';
import { TaskTraceExplorer } from './components/TaskTraceExplorer';

export function App() {
  const [datasetMode, setDatasetMode] = useState<DatasetMode>('live');
  const isLive = datasetMode === 'live';
  const [selectedCaseId, setSelectedCaseId] = useState<string>('task_04_rate_limit_burst');
  const [externalFileRequest, setExternalFileRequest] = useState<{
    path: string;
    token: number;
  } | null>(null);

  const { repoFiles } = ABLATION_DATASET;
  const replay = isLive ? ABLATION_DATASET.liveReplay : ABLATION_DATASET.replay;
  const activeDataset = useMemo(
    () => ({ ...ABLATION_DATASET, replay }),
    [replay],
  );
  const liveRunDate = ABLATION_DATASET.liveReplay.run_timestamp_utc.slice(0, 10);

  const nativeSummary = replay.arm_summaries.find((s) => s.arm === 'native_search');
  const selSummary = replay.arm_summaries.find((s) => s.arm === 'native_search_plus_selector');

  const recallHits = Math.round((selSummary?.evidence_recall ?? 0) * 7);
  const recallPct = ((selSummary?.evidence_recall ?? 0) * 100).toFixed(1);
  const avgProvMs =
    selSummary?.total_provider_latency_ms != null && selSummary.n_cases > 0
      ? selSummary.total_provider_latency_ms / selSummary.n_cases
      : null;
  const avgNetMs =
    selSummary?.total_network_roundtrip_ms != null && selSummary.n_cases > 0
      ? selSummary.total_network_roundtrip_ms / selSummary.n_cases
      : null;

  const scrollToTrace = () => {
    const el = document.getElementById('task-trace-explorer');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white shadow-xs">
              <Terminal className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-mono text-base font-bold tracking-tight text-slate-900">
                  agent-search-ablation
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] font-medium text-slate-600">
                  <GitCommitHorizontal className="h-3.5 w-3.5 text-slate-400" />
                  {replay.repo.repo_id} @ {replay.repo.commit} ({replay.repo.file_count} files)
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Does adding an <code className="font-mono text-slate-700">osp-gen1</code> lookup step
                on top of grep/AST search actually help a coding agent ship more passing code edits?
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="group"
              aria-label="Dataset mode"
              className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100/90 p-0.5 text-xs font-medium"
            >
              <button
                type="button"
                onClick={() => setDatasetMode('live')}
                className={`rounded-md px-2.5 py-1 transition ${
                  isLive
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Live osp-gen1 ({liveRunDate})
              </button>
              <button
                type="button"
                onClick={() => setDatasetMode('fixture')}
                className={`rounded-md px-2.5 py-1 transition ${
                  !isLive
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Synthetic Fixture
              </button>
            </div>

            {isLive ? (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-bold tracking-wide text-emerald-900 shadow-2xs"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                LIVE RUN · osp-gen1 · {liveRunDate}
              </span>
            ) : (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-bold tracking-wide text-amber-900 shadow-2xs"
              >
                <AlertCircle className="h-3.5 w-3.5 text-amber-600" />
                SYNTHETIC FIXTURE REPLAY · LIVE NOT RUN
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] space-y-5 px-6 py-5">
        {/* How osp-gen1 is used & Measured Performance Strip */}
        <OspGen1Explainer liveReplay={ABLATION_DATASET.liveReplay} />

        {/* Headline KPI Cards */}
        <section aria-label="Headline Ablation Metrics" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Passing Tasks (N = 8)</span>
              <CheckCircle2 className="h-4 w-4 text-indigo-600" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-indigo-700">
                {selSummary?.tasks_passed}/{selSummary?.n_cases}
              </span>
              <span className="text-xs font-medium text-slate-600">
                vs {nativeSummary?.tasks_passed}/{nativeSummary?.n_cases} plain search
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Isolated-clone edits: {selSummary?.edit_tasks_passed}/6 vs{' '}
              {nativeSummary?.edit_tasks_passed}/6 · {selSummary?.timeouts}/8 timeouts ·{' '}
              {Math.round((selSummary?.abstention_accuracy ?? 0) * 100)}% abstain
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Found Code vs. Passing Edits</span>
              <FlaskConical className="h-4 w-4 text-rose-600" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-slate-900">
                {recallHits}/7
              </span>
              <span className="text-xs font-medium text-slate-600">
                {recallPct}% tied across arms
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              {isLive ? (
                <>
                  <code>task_07</code> &amp; <code>task_08</code> find the right code yet still fail
                  clone edit tests
                </>
              ) : (
                <>
                  <code>task_08</code> finds the right code on both arms yet still fails unit tests
                </>
              )}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Where Plain Search Wins</span>
              <Scale className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-emerald-700">
                {isLive ? 'T01/03/04' : 'T04'}
              </span>
              <span className="text-xs font-medium text-slate-600">
                {isLive ? 'fewer calls · T02 decoy miss' : '+ fewer calls on T01 & T03'}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              {isLive ? (
                <>
                  Plain grep/AST matches <code>T01</code>/<code>T03</code>/<code>T04</code> with 1
                  fewer call; both hit decoy on <code>task_02</code>
                </>
              ) : (
                <>
                  Plain search passes <code>task_04</code> (6 calls) while lookup cites deprecated{' '}
                  <code>legacy_rate_limit</code>
                </>
              )}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Live Lookup Tokens / Cost</span>
              {isLive ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              ) : (
                <AlertCircle className="h-4 w-4 text-slate-400" />
              )}
            </div>
            {isLive && selSummary?.total_measured_tokens != null ? (
              <>
                <div className="mt-1.5 flex items-baseline gap-2">
                  <span className="font-mono text-2xl font-bold text-emerald-700">
                    {selSummary.total_measured_tokens.toLocaleString()} tok
                  </span>
                  <span className="font-mono text-xs font-semibold text-emerald-800">
                    ${(selSummary.total_measured_cost_usd ?? 0).toFixed(6)}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Avg {avgProvMs?.toFixed(1)}ms prov / {avgNetMs ? (avgNetMs / 1000).toFixed(2) : '—'}s
                  net · {selSummary.tokens_per_success} tok/pass (coding LLM: null)
                </p>
              </>
            ) : (
              <>
                <div className="mt-1.5 flex items-baseline gap-2">
                  <span className="font-mono text-2xl font-bold text-slate-700">N/A</span>
                  <span className="font-mono text-xs text-slate-500">(null · offline replay)</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Read chars (<code>8,587</code>) are never equated to billed tokens; no live API ran
                </p>
              </>
            )}
          </div>
        </section>

        {/* Section 1: Evidence Retrieval vs Edit Completion & Tool-Call Charts */}
        <AblationChartsSection
          replay={replay}
          onSelectTask={(caseId) => {
            setSelectedCaseId(caseId);
            scrollToTrace();
          }}
        />

        {/* Section 2: Interactive Per-Task Trace & Pinned Control Manifest Inspector */}
        <div id="task-trace-explorer">
          <TaskTraceExplorer
            dataset={activeDataset}
            selectedCaseId={selectedCaseId}
            onSelectCase={setSelectedCaseId}
            externalFileRequest={externalFileRequest}
          />
        </div>

        {/* Section 3: Client-Side Lexical Search Playground */}
        <LexicalSearchPlayground
          repoFiles={repoFiles}
          onOpenFileInViewer={(path) => {
            setExternalFileRequest({ path, token: Date.now() });
            scrollToTrace();
          }}
        />
      </main>

      <footer className="mt-8 border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-2 px-6 py-4 text-xs text-slate-500">
          <div>
            <strong>agent-search-ablation</strong> · 100% static bundle · trace schema{' '}
            <code className="font-mono">v{replay.trace_schema_version}</code> · {replay.live_api_note}
          </div>
          <div className="font-mono text-[11px] text-slate-400">
            Code: MIT · Synthetic Fixtures: CC0 1.0 ·{' '}
            {isLive ? `Live API: osp-gen1 (${liveRunDate})` : 'Live API: not run'}
          </div>
        </div>
      </footer>
    </div>
  );
}

export default App;
