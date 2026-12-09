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
  task_01_unique_health_port: 'T01',
  task_02_active_retry_cap: 'T02',
  task_03_unicode_sla_budget: 'T03',
  task_04_rate_limit_burst: 'T04*',
  task_05_feature_flag_precedence: 'T05',
  task_06_unconfigured_saml_issuer: 'T06',
  task_07_cross_module_audit_trace: 'T07†',
  task_08_webhook_hmac_rotation: 'T08‡',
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
      native_search: Math.round(nativeSummary.task_pass_rate * 100),
      native_search_plus_selector: Math.round(selSummary.task_pass_rate * 100),
      nativeLabel: `${nativeSummary.tasks_passed}/${nativeSummary.n_cases}`,
      selLabel: `${selSummary.tasks_passed}/${selSummary.n_cases}`,
    },
    {
      metric: 'Clone Edits (6)',
      native_search: Math.round((nativeSummary.edit_tasks_passed / nativeSummary.edit_tasks_total) * 100),
      native_search_plus_selector: Math.round(
        (selSummary.edit_tasks_passed / selSummary.edit_tasks_total) * 100,
      ),
      nativeLabel: `${nativeSummary.edit_tasks_passed}/${nativeSummary.edit_tasks_total}`,
      selLabel: `${selSummary.edit_tasks_passed}/${selSummary.edit_tasks_total}`,
    },
    {
      metric: 'Found Code (7)',
      native_search: Math.round(nativeSummary.evidence_recall * 100),
      native_search_plus_selector: Math.round(selSummary.evidence_recall * 100),
      nativeLabel: `${nativeRecallHits}/7`,
      selLabel: `${selRecallHits}/7`,
    },
    {
      metric: 'Abstention (1)',
      native_search: Math.round(nativeSummary.abstention_accuracy * 100),
      native_search_plus_selector: Math.round(selSummary.abstention_accuracy * 100),
      nativeLabel: `${Math.round(nativeSummary.abstention_accuracy)}/1`,
      selLabel: `${Math.round(selSummary.abstention_accuracy)}/1`,
    },
  ];

  // Build paired per-task call & read-char data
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
    <section aria-label="Evidence Retrieval vs Edit Completion Split Charts" className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Left Chart: Retrieval vs Completion Split */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 shrink-0 text-indigo-600" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Found Code vs. Passing Edits Split (N = 8)
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Finding the right code is tied at {selRecallHits}/7 ({recallPctStr}%); timeouts &amp; failed clone edits stay in the denominator
              </p>
            </div>
            <span className="shrink-0 rounded-md bg-slate-100 px-2 py-1 font-mono text-[11px] font-semibold text-slate-700">
              6 edits · 2 read-only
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
                  dataKey="native_search"
                  name="Plain Search (grep/AST)"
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
                  dataKey="native_search_plus_selector"
                  name="Search + osp-gen1 Lookup"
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

          {/* Failure & Denominator Taxonomy */}
          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-[11px]">
            <button
              type="button"
              onClick={() => onSelectTask('task_08_webhook_hmac_rotation')}
              className="rounded-lg bg-rose-50/70 px-2.5 py-1.5 text-left text-rose-950 transition hover:bg-rose-100/70"
            >
              <div className="flex items-center gap-1 font-semibold">
                <FlaskConical className="h-3 w-3 text-rose-600" />
                Failed Runs ({nativeSummary.failed_runs} vs {selSummary.failed_runs})
              </div>
              <div className="mt-0.5 text-[10px] text-rose-800">
                {isLive ? 'T07 & T08: found right code, edit failed' : 'T08: found right code, test failed'}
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
                {isLive ? '0 timeouts across N=8 live tasks' : 'T07 kept in N=8 denominator'}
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
                Decoy / Wrong File ({nativeSummary.valid_span_wrong_evidence} vs{' '}
                {selSummary.valid_span_wrong_evidence})
              </div>
              <div className="mt-0.5 text-[10px] text-amber-800">
                {isLive ? 'T02: legacy_v1.toml decoy hit' : 'T04: lookup hits legacy decoy'}
              </div>
            </button>
          </div>
        </div>

        {/* Right Chart: Per-Task Tool Calls & Read/Selector Chars */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Wrench className="h-4 w-4 shrink-0 text-amber-600" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Tool Calls &amp; Read Volume (Plain Search Wins &amp; Overhead)
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {rightChartMode === 'calls'
                  ? isLive
                    ? `${nativeSummary.total_tool_calls} vs ${selSummary.total_tool_calls} total tool calls — plain search saves 1 call on T01, T03 & T04; osp-gen1 wins T05 & T06`
                    : '35 vs 43 total tool calls — plain search wins outright on T04 and saves calls on T01 & T03'
                  : '8,587 characters read on both arms (+8,587 lookup input chars; chars != tokens)'}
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
                Read / Lookup Chars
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
                    tick={{ fill: '#334155', fontSize: 11, fontWeight: 600 }}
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
                    name="Plain Search (35 total)"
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
                    name="Search + osp-gen1 (43 total)"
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
                    tick={{ fill: '#334155', fontSize: 11, fontWeight: 600 }}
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
                    name="Files Read Chars (both arms)"
                    fill="#334155"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={22}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="selectorInputChars"
                    name="Lookup Input Chars (extra)"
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
                  <strong>Plain search uses fewer calls on</strong>{' '}
                  <button
                    type="button"
                    onClick={() => onSelectTask('task_01_unique_health_port')}
                    className="font-mono font-semibold underline decoration-emerald-400 underline-offset-2"
                  >
                    T01
                  </button>
                  ,{' '}
                  <button
                    type="button"
                    onClick={() => onSelectTask('task_03_unicode_sla_budget')}
                    className="font-mono font-semibold underline decoration-emerald-400 underline-offset-2"
                  >
                    T03
                  </button>
                  ,{' '}
                  <button
                    type="button"
                    onClick={() => onSelectTask('task_04_rate_limit_burst')}
                    className="font-mono font-semibold underline decoration-emerald-400 underline-offset-2"
                  >
                    T04
                  </button>{' '}
                  · osp-gen1 wins{' '}
                  <button
                    type="button"
                    onClick={() => onSelectTask('task_05_feature_flag_precedence')}
                    className="font-mono font-bold underline decoration-indigo-400 underline-offset-2"
                  >
                    T05
                  </button>{' '}
                  &amp;{' '}
                  <button
                    type="button"
                    onClick={() => onSelectTask('task_06_unconfigured_saml_issuer')}
                    className="font-mono font-bold underline decoration-indigo-400 underline-offset-2"
                  >
                    T06
                  </button>
                </>
              ) : (
                <>
                  <strong>Native wins outright on</strong>{' '}
                  <button
                    type="button"
                    onClick={() => onSelectTask('task_04_rate_limit_burst')}
                    className="font-mono font-bold underline decoration-emerald-400 underline-offset-2 hover:text-emerald-950"
                  >
                    T04*
                  </button>{' '}
                  (6 vs 7 calls, PASS vs legacy decoy) &amp; fewer calls on{' '}
                  <button
                    type="button"
                    onClick={() => onSelectTask('task_01_unique_health_port')}
                    className="font-mono font-semibold underline decoration-slate-300 underline-offset-2"
                  >
                    T01
                  </button>
                  ,{' '}
                  <button
                    type="button"
                    onClick={() => onSelectTask('task_03_unicode_sla_budget')}
                    className="font-mono font-semibold underline decoration-slate-300 underline-offset-2"
                  >
                    T03
                  </button>
                </>
              )}
            </div>
            <span className="font-mono text-[10px] text-slate-400">
              {isLive ? 'T02 decoy · T07/T08 split' : '†T07 timeout · ‡T08 split'}
            </span>
          </div>
        </div>
      </div>

      {/* Honest Telemetry & Chars-Not-Tokens Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs shadow-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-700">
          <span>
            <strong>Read Chars (both arms):</strong>{' '}
            <code className="font-mono text-slate-900">8,587</code>
          </span>
          <span className="text-slate-300">|</span>
          <span>
            <strong>Lookup Input Chars:</strong>{' '}
            <code className="font-mono text-slate-900">8,587</code> (chars ≠ tokens)
          </span>
          <span className="text-slate-300">|</span>
          <span>
            <strong>Invalid Citations:</strong> <code className="font-mono text-emerald-700">0</code>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-600">
          {isLive && selSummary.total_measured_tokens != null ? (
            <>
              <span>
                measured_tokens:{' '}
                <strong className="text-emerald-800">
                  {selSummary.total_measured_tokens.toLocaleString()}
                </strong>
              </span>
              <span>
                measured_cost_usd:{' '}
                <strong className="text-emerald-800">
                  ${(selSummary.total_measured_cost_usd ?? 0).toFixed(6)}
                </strong>
              </span>
              <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-sans font-semibold text-emerald-800 ring-1 ring-emerald-200">
                live_api_run: true (osp-gen1)
              </span>
            </>
          ) : (
            <>
              <span>
                measured_tokens: <strong className="text-slate-900">N/A (null)</strong>
              </span>
              <span>
                measured_cost_usd: <strong className="text-slate-900">N/A (null)</strong>
              </span>
              <span className="rounded bg-amber-50 px-1.5 py-0.5 font-sans font-semibold text-amber-800 ring-1 ring-amber-200">
                live_api_run: false
              </span>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
