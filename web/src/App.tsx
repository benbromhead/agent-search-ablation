import { useMemo, useState } from 'react';
import { ABLATION_DATASET } from 'virtual:ablation-dataset';
import {
  AlertCircle,
  BarChart2,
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
  const [selectedCaseId, setSelectedCaseId] = useState<string>('task_05_feature_flag_precedence');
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
                  {replay.repo.repo_id} ({replay.repo.file_count} files)
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Comparing standard grep + AST search against adding an{' '}
                <code className="font-mono text-slate-700">osp-gen1</code> lookup step on real code
                edit tasks
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="group"
              aria-label="Dataset mode"
              className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100/90 p-0.5 text-xs font-semibold"
            >
              <button
                type="button"
                onClick={() => setDatasetMode('live')}
                className={`rounded-md px-3 py-1 transition ${
                  isLive
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Live osp-gen1 run
              </button>
              <button
                type="button"
                onClick={() => setDatasetMode('fixture')}
                className={`rounded-md px-3 py-1 transition ${
                  !isLive
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Offline sample data
              </button>
            </div>

            {isLive ? (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900 shadow-2xs"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                Live run · {liveRunDate}
              </span>
            ) : (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900 shadow-2xs"
              >
                <AlertCircle className="h-3.5 w-3.5 text-amber-600" />
                Offline sample data · live API not run
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] space-y-6 px-6 py-5">
        {/* Narrative Overview + Approach Cards + Measured Live Summary */}
        <OspGen1Explainer liveReplay={ABLATION_DATASET.liveReplay} />

        {/* Measured Results Section */}
        <section aria-label="Measured Results" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
            <div className="flex items-center gap-2">
              <BarChart2 className="h-4 w-4 text-indigo-600" />
              <h2 className="text-sm font-bold tracking-tight text-slate-900">
                Measured Results
              </h2>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  isLive
                    ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                    : 'bg-amber-50 text-amber-900 ring-1 ring-amber-200'
                }`}
              >
                {isLive ? `Live osp-gen1 run (${liveRunDate})` : 'Offline sample data'}
              </span>
            </div>
            <span className="text-xs text-slate-500">
              Recorded outcomes across all 8 tasks — click any task or chart callout to inspect
              details
            </span>
          </div>

          {/* Headline KPI Cards */}
          <div
            aria-label="Headline Comparison Metrics"
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Tasks Passed (8 total)</span>
                <CheckCircle2 className="h-4 w-4 text-indigo-600" />
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="font-mono text-2xl font-bold text-indigo-700">
                  {selSummary?.tasks_passed}/{selSummary?.n_cases}
                </span>
                <span className="text-xs font-medium text-slate-600">
                  vs {nativeSummary?.tasks_passed}/{nativeSummary?.n_cases} standard search
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                Code edits: {selSummary?.edit_tasks_passed}/6 vs {nativeSummary?.edit_tasks_passed}
                /6 · {selSummary?.timeouts}/8 timeouts ·{' '}
                {Math.round((selSummary?.abstention_accuracy ?? 0) * 100)}% Correct &apos;Not
                found&apos;
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Found Right Code vs. Working Fix</span>
                <FlaskConical className="h-4 w-4 text-rose-600" />
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="font-mono text-2xl font-bold text-slate-900">
                  {recallHits}/7
                </span>
                <span className="text-xs font-medium text-slate-600">
                  {recallPct}% tied across both setups
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                {isLive
                  ? 'Tasks 7 & 8 find the right code yet still fail isolated-clone unit tests'
                  : 'Task 8 finds the right code on both setups yet still fails unit tests'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Where Standard Search Wins</span>
                <Scale className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="font-mono text-xl font-bold text-emerald-700">
                  {isLive ? 'Tasks 1, 3, 4' : 'Task 4'}
                </span>
                <span className="text-xs font-medium text-slate-600">
                  {isLive ? '1 fewer call each' : '+ fewer calls on Tasks 1 & 3'}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                {isLive
                  ? 'Standard grep + AST matches Tasks 1, 3, and 4 with 1 fewer step; both miss Task 2 decoy'
                  : 'Standard search passes Task 4 (6 calls) while lookup hits deprecated rate-limit decoy'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>osp-gen1 Lookup Tokens &amp; Cost</span>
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
                    Avg {avgProvMs?.toFixed(1)} ms model /{' '}
                    {avgNetMs ? (avgNetMs / 1000).toFixed(2) : '—'} s network ·{' '}
                    {selSummary.tokens_per_success} tok/pass
                  </p>
                </>
              ) : (
                <>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className="font-mono text-2xl font-bold text-slate-700">Not run</span>
                    <span className="text-xs text-slate-500">(offline sample data)</span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Code read (<code>8,587</code> chars) is never counted as billed API tokens
                  </p>
                </>
              )}
            </div>
          </div>

          {/* Section 1: Charts */}
          <AblationChartsSection
            replay={replay}
            onSelectTask={(caseId) => {
              setSelectedCaseId(caseId);
              scrollToTrace();
            }}
          />

          {/* Section 2: Task-by-Task Explorer */}
          <div id="task-trace-explorer">
            <TaskTraceExplorer
              dataset={activeDataset}
              selectedCaseId={selectedCaseId}
              onSelectCase={setSelectedCaseId}
              externalFileRequest={externalFileRequest}
            />
          </div>
        </section>

        {/* Interactive Sandbox Section (Clearly Separated from Measured Results) */}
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
            <strong>agent-search-ablation</strong> · Static comparison bundle ·{' '}
            {isLive
              ? `Live osp-gen1 run recorded ${liveRunDate} (coding-LLM tokens not measured)`
              : 'Offline sample data replay (live API not run)'}
          </div>
          <div className="font-mono text-[11px] text-slate-400">
            Code: MIT · Sample Repo: CC0 1.0
          </div>
        </div>
      </footer>
    </div>
  );
}

export default App;
