import { useState } from 'react';
import { ABLATION_DATASET } from 'virtual:ablation-dataset';
import {
  AlertCircle,
  CheckCircle2,
  FlaskConical,
  GitCommitHorizontal,
  Scale,
  Terminal,
} from 'lucide-react';
import { AblationChartsSection } from './components/AblationChartsSection';
import { LexicalSearchPlayground } from './components/LexicalSearchPlayground';
import { TaskTraceExplorer } from './components/TaskTraceExplorer';

export function App() {
  // Default to task_04_rate_limit_burst: spotlights native_search winning outright over selector's legacy decoy
  const [selectedCaseId, setSelectedCaseId] = useState<string>('task_04_rate_limit_burst');
  const [externalFileRequest, setExternalFileRequest] = useState<{
    path: string;
    token: number;
  } | null>(null);

  const { replay, repoFiles } = ABLATION_DATASET;
  const nativeSummary = replay.arm_summaries.find((s) => s.arm === 'native_search');
  const selSummary = replay.arm_summaries.find((s) => s.arm === 'native_search_plus_selector');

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
                Controlled single-variable search ablation separating evidence retrieval from
                disposable-clone edit completion
              </p>
            </div>
          </div>

          <span
            role="status"
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-bold tracking-wide text-amber-900 shadow-2xs"
          >
            <AlertCircle className="h-3.5 w-3.5 text-amber-600" />
            SYNTHETIC FIXTURE REPLAY · LIVE NOT RUN
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] space-y-5 px-6 py-5">
        {/* Headline KPI Cards */}
        <section aria-label="Headline Ablation Metrics" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Task Completion (N = 8)</span>
              <CheckCircle2 className="h-4 w-4 text-indigo-600" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-indigo-700">
                {selSummary?.tasks_passed}/{selSummary?.n_cases}
              </span>
              <span className="text-xs font-medium text-slate-600">
                vs {nativeSummary?.tasks_passed}/{nativeSummary?.n_cases} native_search
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Disposable-clone edits: {selSummary?.edit_tasks_passed}/6 vs{' '}
              {nativeSummary?.edit_tasks_passed}/6 · 1/8 timeout kept in denom
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Evidence Recall vs. Edits</span>
              <FlaskConical className="h-4 w-4 text-rose-600" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-slate-900">5/7</span>
              <span className="text-xs font-medium text-slate-600">71.4% tied across arms</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              <code>task_08</code> retrieves exact evidence on both arms yet fails unit tests
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Where Native Search Wins</span>
              <Scale className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-emerald-700">T04</span>
              <span className="text-xs font-medium text-slate-600">
                + fewer calls on T01 &amp; T03
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Native passes <code>task_04</code> (6 calls) while selector cites deprecated{' '}
              <code>legacy_rate_limit</code>
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Live Tokens / Cost USD</span>
              <AlertCircle className="h-4 w-4 text-slate-400" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-slate-700">N/A</span>
              <span className="font-mono text-xs text-slate-500">(null · offline replay)</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Read chars (<code>8,587</code>) are never equated to billed tokens; no live API ran
            </p>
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
            dataset={ABLATION_DATASET}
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
            <strong>agent-search-ablation</strong> · 100% static offline bundle · trace schema{' '}
            <code className="font-mono">v{replay.trace_schema_version}</code> · {replay.live_api_note}
          </div>
          <div className="font-mono text-[11px] text-slate-400">
            Code: MIT · Synthetic Fixtures: CC0 1.0 · Live API: not run
          </div>
        </div>
      </footer>
    </div>
  );
}

export default App;
