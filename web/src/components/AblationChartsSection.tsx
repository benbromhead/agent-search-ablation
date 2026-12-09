import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, BarChart3, Clock, FlaskConical, Wrench } from 'lucide-react';
import type { ArmSummary, ReplayPayload } from '../types/dataset';

interface AblationChartsSectionProps {
  replay: ReplayPayload;
  onSelectTask: (caseId: string) => void;
}

const SHORT_TASK_LABELS: Record<string, string> = {
  task_01_unique_health_port: 'Task 1',
  task_02_active_retry_cap: 'Task 2',
  task_03_unicode_sla_budget: 'Task 3',
  task_04_rate_limit_burst: 'Task 4',
  task_05_feature_flag_precedence: 'Task 5',
  task_06_unconfigured_saml_issuer: 'Task 6',
  task_07_cross_module_audit_trace: 'Task 7',
  task_08_webhook_hmac_rotation: 'Task 8',
};

export function AblationChartsSection({ replay, onSelectTask }: AblationChartsSectionProps) {
  const [rightChartMode, setRightChartMode] = useState<'calls' | 'chars'>('calls');

  const nativeSummary = replay.arm_summaries.find((s) => s.arm === 'native_search') as ArmSummary;
  const selSummary = replay.arm_summaries.find(
    (s) => s.arm === 'native_search_plus_selector',
  ) as ArmSummary;

  const isLive = replay.live_api_run;
  const nativeRecallHits = Math.round(nativeSummary.evidence_recall * 7);
  const selRecallHits = Math.round(selSummary.evidence_recall * 7);
  const recallPctStr = (selSummary.evidence_recall * 100).toFixed(1);

  const splitMetricData = [
    {
      metric: 'Tasks Passed (8)',
      standardSearch: Math.round(nativeSummary.task_pass_rate * 100),
      withLookup: Math.round(selSummary.task_pass_rate * 100),
      nativeLabel: `${nativeSummary.tasks_passed}/${nativeSummary.n_cases}`,
      selLabel: `${selSummary.tasks_passed}/${selSummary.n_cases}`,
    },
    {
      metric: 'Code Edits (6)',
      standardSearch: Math.round(
        (nativeSummary.edit_tasks_passed / nativeSummary.edit_tasks_total) * 100,
      ),
      withLookup: Math.round((selSummary.edit_tasks_passed / selSummary.edit_tasks_total) * 100),
      nativeLabel: `${nativeSummary.edit_tasks_passed}/${nativeSummary.edit_tasks_total}`,
      selLabel: `${selSummary.edit_tasks_passed}/${selSummary.edit_tasks_total}`,
    },
    {
      metric: 'Found Code (7)',
      standardSearch: Math.round(nativeSummary.evidence_recall * 100),
      withLookup: Math.round(selSummary.evidence_recall * 100),
      nativeLabel: `${nativeRecallHits}/7`,
      selLabel: `${selRecallHits}/7`,
    },
    {
      metric: "Correct 'Not found' (1)",
      standardSearch: Math.round(nativeSummary.abstention_accuracy * 100),
      withLookup: Math.round(selSummary.abstention_accuracy * 100),
      nativeLabel: `${Math.round(nativeSummary.abstention_accuracy)}/1`,
      selLabel: `${Math.round(selSummary.abstention_accuracy)}/1`,
    },
  ];

  const orderedCaseIds = Array.from(new Set(replay.rows.map((r) => r.case_id)));
  const perTaskData = orderedCaseIds.map((caseId) => {
    const nat = replay.rows.find((r) => r.case_id === caseId && r.arm === 'native_search');
    const sel = replay.rows.find(
      (r) => r.case_id === caseId && r.arm === 'native_search_plus_selector',
    );
    return {
      caseId,
      label: SHORT_TASK_LABELS[caseId] ?? caseId,
      nativeCalls: nat?.tool_calls ?? 0,
      selectorCalls: sel?.tool_calls ?? 0,
      filesReadChars: nat?.files_read_chars ?? 0,
      selectorInputChars: sel?.selector_input_chars ?? 0,
    };
  });

  return (
    <section aria-label="Comparison Charts" className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Left Chart: Finding Code vs Working Fixes */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 shrink-0 text-indigo-600" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Found Code vs. Passing Fixes (8 Tasks)
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Both setups find the right code on {selRecallHits}/7 tasks ({recallPctStr}%); failed
                edits and timeouts stay counted in the total
              </p>
            </div>
            <span className="shrink-0 rounded-md bg-slate-100 px-2 py-1 font-mono text-[11px] font-semibold text-slate-700">
              6 edits · 2 checks
            </span>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={splitMetricData}
                margin={{ top: 22, right: 12, left: -12, bottom: 4 }}
                barGap={6}
                barCategoryGap="24%"
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="metric"
                  tick={{ fill: '#334155', fontSize: 11, fontWeight: 500 }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 25, 50, 75, 100]}
                  tickFormatter={(v: number) => `${v}%`}
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: '#f8fafc' }}
                  contentStyle={{
                    backgroundColor: '#ffffff',
                    borderColor: '#e2e8f0',
                    borderRadius: '8px',
                    fontSize: '12px',
                    boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                  }}
                  formatter={(value: number, name: string) => [`${value}%`, name]}
                />
                <Legend
                  verticalAlign="bottom"
                  height={28}
                  iconType="circle"
                  wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }}
                />
                <Bar
                  dataKey="standardSearch"
                  name="Standard grep + AST search"
                  fill="#059669"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={34}
                  isAnimationActive={false}
                >
                  <LabelList
                    dataKey="nativeLabel"
                    position="top"
                    fill="#047857"
                    fontSize={11}
                    fontWeight={600}
                  />
                </Bar>
                <Bar
                  dataKey="withLookup"
                  name="Standard search + osp-gen1 lookup"
                  fill="#4f46e5"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={34}
                  isAnimationActive={false}
                >
                  <LabelList
                    dataKey="selLabel"
                    position="top"
                    fill="#4338ca"
                    fontSize={11}
                    fontWeight={600}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Clickable Miss Callouts */}
          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-[11px]">
            <button
              type="button"
              onClick={() => onSelectTask('task_08_webhook_hmac_rotation')}
              className="rounded-lg bg-rose-50/70 px-2.5 py-1.5 text-left text-rose-950 transition hover:bg-rose-100/70"
            >
              <div className="flex items-center gap-1 font-semibold">
                <FlaskConical className="h-3 w-3 text-rose-600" />
                Failed Edits ({nativeSummary.failed_runs} vs {selSummary.failed_runs})
              </div>
              <div className="mt-0.5 text-[10px] text-rose-800">
                {isLive
                  ? 'Tasks 7 & 8: found code, edit failed'
                  : 'Task 8: found code, test failed'}
              </div>
            </button>
            <button
              type="button"
              onClick={() => onSelectTask('task_07_cross_module_audit_trace')}
              className="rounded-lg bg-slate-100/90 px-2.5 py-1.5 text-left text-slate-900 transition hover:bg-slate-200/70"
            >
              <div className="flex items-center gap-1 font-semibold">
                <Clock className="h-3 w-3 text-slate-600" />
                Timeouts ({nativeSummary.timeouts} vs {selSummary.timeouts})
              </div>
              <div className="mt-0.5 text-[10px] text-slate-600">
                {isLive ? '0 timeouts across all 8 tasks' : 'Task 7 timed out in sample data'}
              </div>
            </button>
            <button
              type="button"
              onClick={() =>
                onSelectTask(isLive ? 'task_02_active_retry_cap' : 'task_04_rate_limit_burst')
              }
              className="rounded-lg bg-amber-50/80 px-2.5 py-1.5 text-left text-amber-950 transition hover:bg-amber-100/80"
            >
              <div className="flex items-center gap-1 font-semibold">
                <AlertTriangle className="h-3 w-3 text-amber-600" />
                Real Quote, Wrong File ({nativeSummary.valid_span_wrong_evidence} vs{' '}
                {selSummary.valid_span_wrong_evidence})
              </div>
              <div className="mt-0.5 text-[10px] text-amber-800">
                {isLive
                  ? 'Task 2: hit legacy_v1.toml decoy'
                  : 'Task 4: lookup hit legacy decoy'}
              </div>
            </button>
          </div>
        </div>

        {/* Right Chart: Per-Task Tool Calls & Code Volume */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Wrench className="h-4 w-4 shrink-0 text-amber-600" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Tool Calls &amp; Code Volume per Task
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {rightChartMode === 'calls'
                  ? isLive
                    ? `${nativeSummary.total_tool_calls} vs ${selSummary.total_tool_calls} total calls — standard search saves 1 step on Tasks 1, 3 & 4; osp-gen1 wins Tasks 5 & 6`
                    : `${nativeSummary.total_tool_calls} vs ${selSummary.total_tool_calls} total calls — standard search wins Task 4 and saves steps on Tasks 1 & 3`
                  : '8,587 characters of code read on both setups (+8,587 characters sent to osp-gen1)'}
              </p>
            </div>
            <div className="inline-flex shrink-0 rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-medium">
              <button
                type="button"
                onClick={() => setRightChartMode('calls')}
                className={`rounded-md px-2.5 py-1 transition ${
                  rightChartMode === 'calls'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Tool Calls
              </button>
              <button
                type="button"
                onClick={() => setRightChartMode('chars')}
                className={`rounded-md px-2.5 py-1 transition ${
                  rightChartMode === 'chars'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Code Read vs. Sent
              </button>
            </div>
          </div>

          <div className="h-64 w-full">
            {rightChartMode === 'calls' ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={perTaskData}
                  margin={{ top: 22, right: 12, left: -16, bottom: 4 }}
                  barGap={3}
                  barCategoryGap="20%"
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#334155', fontSize: 11, fontWeight: 500 }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 12]}
                    ticks={[0, 3, 6, 9, 12]}
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#f8fafc' }}
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      borderColor: '#e2e8f0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend
                    verticalAlign="bottom"
                    height={28}
                    iconType="circle"
                    wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }}
                  />
                  <Bar
                    dataKey="nativeCalls"
                    name={`Standard grep + AST search (${nativeSummary.total_tool_calls} total)`}
                    fill="#059669"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={22}
                    isAnimationActive={false}
                  >
                    <LabelList
                      dataKey="nativeCalls"
                      position="top"
                      fill="#047857"
                      fontSize={10}
                      fontWeight={600}
                    />
                  </Bar>
                  <Bar
                    dataKey="selectorCalls"
                    name={`Standard search + osp-gen1 (${selSummary.total_tool_calls} total)`}
                    fill="#d97706"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={22}
                    isAnimationActive={false}
                  >
                    <LabelList
                      dataKey="selectorCalls"
                      position="top"
                      fill="#b45309"
                      fontSize={10}
                      fontWeight={600}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={perTaskData}
                  margin={{ top: 22, right: 12, left: 0, bottom: 4 }}
                  barGap={3}
                  barCategoryGap="20%"
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#334155', fontSize: 11, fontWeight: 500 }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 2800]}
                    ticks={[0, 700, 1400, 2100, 2800]}
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#f8fafc' }}
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      borderColor: '#e2e8f0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    formatter={(value: number, name: string) => [
                      `${value.toLocaleString()} chars`,
                      name,
                    ]}
                  />
                  <Legend
                    verticalAlign="bottom"
                    height={28}
                    iconType="circle"
                    wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }}
                  />
                  <Bar
                    dataKey="filesReadChars"
                    name="Code read (both setups)"
                    fill="#334155"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={22}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="selectorInputChars"
                    name="Code sent to osp-gen1"
                    fill="#d97706"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={22}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
            <div className="text-emerald-900">
              {isLive ? (
                <>
                  <strong>Standard search is leaner on</strong>{' '}
                  <button
                    type="button"
                    onClick={() => onSelectTask('task_01_unique_health_port')}
                    className="font-semibold underline decoration-emerald-400 underline-offset-2"
                  >
                    Task 1
                  </button>
                  ,{' '}
                  <button
                    type="button"
                    onClick={() => onSelectTask('task_03_unicode_sla_budget')}
                    className="font-semibold underline decoration-emerald-400 underline-offset-2"
                  >
                    Task 3
                  </button>
                  ,{' '}
                  <button
                    type="button"
                    onClick={() => onSelectTask('task_04_rate_limit_burst')}
                    className="font-semibold underline decoration-emerald-400 underline-offset-2"
                  >
                    Task 4
                  </button>{' '}
                  · <strong>osp-gen1 wins</strong>{' '}
                  <button
                    type="button"
                    onClick={() => onSelectTask('task_05_feature_flag_precedence')}
                    className="font-semibold text-indigo-800 underline decoration-indigo-400 underline-offset-2"
                  >
                    Task 5
                  </button>{' '}
                  &amp;{' '}
                  <button
                    type="button"
                    onClick={() => onSelectTask('task_06_unconfigured_saml_issuer')}
                    className="font-semibold text-indigo-800 underline decoration-indigo-400 underline-offset-2"
                  >
                    Task 6
                  </button>
                </>
              ) : (
                <>
                  <strong>Standard search wins outright on</strong>{' '}
                  <button
                    type="button"
                    onClick={() => onSelectTask('task_04_rate_limit_burst')}
                    className="font-semibold underline decoration-emerald-400 underline-offset-2 hover:text-emerald-950"
                  >
                    Task 4
                  </button>{' '}
                  (6 vs 7 calls) &amp; saves steps on{' '}
                  <button
                    type="button"
                    onClick={() => onSelectTask('task_01_unique_health_port')}
                    className="font-semibold underline decoration-slate-300 underline-offset-2"
                  >
                    Task 1
                  </button>{' '}
                  &amp;{' '}
                  <button
                    type="button"
                    onClick={() => onSelectTask('task_03_unicode_sla_budget')}
                    className="font-semibold underline decoration-slate-300 underline-offset-2"
                  >
                    Task 3
                  </button>
                </>
              )}
            </div>
            <span className="text-[11px] text-slate-400">
              {isLive ? 'Task 2 decoy · Tasks 7–8 edit fail' : 'Task 7 timeout · Task 8 edit fail'}
            </span>
          </div>
        </div>
      </div>

      {/* Plain-English Volume & Cost Footer Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs shadow-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-700">
          <span>
            <strong>Code read (both setups):</strong>{' '}
            <code className="font-mono text-slate-900">
              {nativeSummary.total_files_read_chars.toLocaleString()} chars
            </code>
          </span>
          <span className="text-slate-300">|</span>
          <span>
            <strong>Code sent to osp-gen1:</strong>{' '}
            <code className="font-mono text-slate-900">
              {(selSummary.total_selector_input_chars ?? 0).toLocaleString()} chars
            </code>{' '}
            <span className="text-slate-500">(characters ≠ tokens)</span>
          </span>
          <span className="text-slate-300">|</span>
          <span>
            <strong>Invalid quotes:</strong>{' '}
            <code className="font-mono text-emerald-700">{selSummary.invalid_spans}</code>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
          {isLive && selSummary.total_measured_tokens != null ? (
            <>
              <span>
                Billed tokens:{' '}
                <strong className="font-mono text-emerald-800">
                  {selSummary.total_measured_tokens.toLocaleString()}
                </strong>
              </span>
              <span>
                Billed cost:{' '}
                <strong className="font-mono text-emerald-800">
                  ${(selSummary.total_measured_cost_usd ?? 0).toFixed(6)}
                </strong>
              </span>
              <span className="rounded bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800 ring-1 ring-emerald-200">
                Live osp-gen1 run
              </span>
            </>
          ) : (
            <>
              <span>
                Billed tokens: <strong className="font-mono text-slate-900">Not run</strong>
              </span>
              <span>
                Billed cost: <strong className="font-mono text-slate-900">Not run</strong>
              </span>
              <span className="rounded bg-amber-50 px-2 py-0.5 font-semibold text-amber-800 ring-1 ring-amber-200">
                Offline sample data
              </span>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
