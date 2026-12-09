export type ArmName = 'native_search' | 'native_search_plus_selector';
export type DatasetMode = 'live' | 'fixture';

export interface RepoFileRecord {
  path: string;
  text: string;
  sha256: string;
  codePointLength: number;
  utf8ByteLength: number;
  isLegacyDecoy: boolean;
}

export interface TaskSpec {
  case_id: string;
  kind: 'feature_edit' | 'config_edit' | 'read_only_config' | 'read_only_abstention';
  title: string;
  question: string;
  search_terms: string[];
  symbol_queries: string[];
}

export interface TasksManifest {
  manifest_version: string;
  repo: {
    repo_id: string;
    commit: string;
    manifest_sha256: string;
    line_endings: string;
    encoding: string;
  };
  ablation_contract: {
    condition: string;
    runner_version: string;
    prompt_template_path: string;
    fixed_across_arms: string[];
    varied_variable: string;
    budgets: {
      max_tool_calls: number;
      timeout_ms: number;
      max_files_read: number;
    };
    tool_permissions: Record<ArmName, string[]>;
  };
  tasks: TaskSpec[];
}

export interface GoldCaseLabel {
  expect_abstention: boolean;
  expected_path: string | null;
  expected_start: number | null;
  expected_end: number | null;
  expected_text: string | null;
  decoy_paths: string[];
  decoy_substrings?: string[];
  acceptance_test_name: string | null;
  acceptance_test_code: string | null;
}

export interface GoldLabelsFile {
  label_schema_version: string;
  note: string;
  cases: Record<string, GoldCaseLabel>;
}

export interface ArmSummary {
  arm: ArmName;
  n_cases: number;
  tasks_passed: number;
  task_pass_rate: number;
  edit_tasks_total: number;
  edit_tasks_passed: number;
  evidence_recall: number;
  evidence_coverage: number;
  abstention_accuracy: number;
  valid_span_wrong_evidence: number;
  invalid_spans: number;
  failed_runs: number;
  timeouts: number;
  errors: number;
  total_tool_calls: number;
  total_files_read_chars: number;
  total_selector_input_chars: number | null;
  total_measured_tokens: number | null;
  tokens_per_success: number | null;
  total_measured_cost_usd: number | null;
  total_local_exec_ms: number;
  total_network_roundtrip_ms: number | null;
  total_provider_latency_ms: number | null;
}

export interface TraceReceipt {
  source_id: string;
  repo_id: string;
  commit: string;
  path: string;
  submitted_text_sha256: string;
  start: number;
  end: number;
  start_line: number;
  end_line: number;
  quoted_text: string;
  status: string;
  valid_span: boolean;
  validation_error: string | null;
  score: number | null;
}

export interface CloneTestResult {
  executed: boolean;
  passed: boolean;
  edited_path: string | null;
  baseline_tests_passed: boolean | null;
  acceptance_test_passed: boolean;
  summary: string;
  exec_ms: number;
}

export interface TraceRow {
  case_id: string;
  task_kind: string;
  arm: ArmName;
  mode: string;
  condition: string;
  model: string;
  version: string;
  status: string;
  outcome:
    | 'correct_evidence'
    | 'wrong_evidence_valid_span'
    | 'correct_abstention'
    | 'failed_run'
    | 'timeout'
    | string;
  valid_span: boolean | null;
  right_evidence: boolean;
  abstained: boolean;
  task_passed: boolean;
  timed_out: boolean;
  end_to_end_ms: number;
  local_exec_ms: number;
  network_roundtrip_ms: number | null;
  provider_latency_ms: number | null;
  tool_calls: number;
  files_read: string[];
  files_read_chars: number;
  selector_input_chars: number | null;
  input_uncached_tokens: number | null;
  input_cached_tokens: number | null;
  output_tokens: number | null;
  selector_tokens: number | null;
  measured_cost: number | null;
  receipts: TraceReceipt[];
  clone_test_result: CloneTestResult | null;
  error_detail: string | null;
  request_id: string | null;
}

export interface ReplayPayload {
  trace_schema_version: string;
  variant: string;
  mode: string;
  synthetic_fixture_replay: boolean;
  live_api_run: boolean;
  live_api_note: string;
  run_timestamp_utc: string;
  cache_condition: string;
  repo: {
    repo_id: string;
    commit: string;
    manifest_sha256: string;
    line_endings: string;
    file_count: number;
  };
  ablation_contract: TasksManifest['ablation_contract'] & {
    prompt_template_sha256: string;
    task_count: number;
  };
  arm_summaries: ArmSummary[];
  rows: TraceRow[];
}

export interface AblationDataset {
  tasksManifest: TasksManifest;
  goldLabels: GoldLabelsFile;
  promptTemplate: string;
  replay: ReplayPayload;
  liveReplay: ReplayPayload;
  repoFiles: RepoFileRecord[];
}
