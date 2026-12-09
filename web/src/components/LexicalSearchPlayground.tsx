import { useMemo, useState } from 'react';
import { AlertTriangle, ArrowUpRight, Search } from 'lucide-react';
import { runLexicalSearch } from '../lib/searchAndReceipts';
import type { RepoFileRecord } from '../types/dataset';

interface LexicalSearchPlaygroundProps {
  repoFiles: RepoFileRecord[];
  onOpenFileInViewer: (path: string) => void;
}

const PRESET_QUERIES = [
  { label: 'max_retries (v1 vs v2 decoy)', query: 'max_retries' },
  { label: 'rate_limit (legacy trap)', query: 'rate_limit' },
  { label: 'Café / € (UTF-8 drift)', query: 'Café' },
  { label: 'SAML (absent feature)', query: 'SAML' },
  { label: 'verify_webhook_hmac', query: 'verify_webhook_hmac' },
  { label: 'DEFAULT_HEALTH_PORT', query: 'DEFAULT_HEALTH_PORT' },
];

export function LexicalSearchPlayground({
  repoFiles,
  onOpenFileInViewer,
}: LexicalSearchPlaygroundProps) {
  const [query, setQuery] = useState('max_retries');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [excludeLegacyDecoys, setExcludeLegacyDecoys] = useState(false);

  const hits = useMemo(
    () =>
      runLexicalSearch(repoFiles, query, {
        caseSensitive,
        excludeLegacyDecoys,
      }),
    [repoFiles, query, caseSensitive, excludeLegacyDecoys],
  );

  const decoyHitsCount = hits.filter((h) => h.isLegacyDecoy).length;
  const activeHitsCount = hits.length - decoyHitsCount;

  return (
    <section
      aria-label="Interactive Client-Side Lexical Search Playground"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              Interactive Client-Side Lexical Search Playground (Pure TypeScript)
            </h2>
            <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
              12 beacon-config-service files
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Search the pinned synthetic repository directly in your browser to inspect line hits, v1
            decoys (<code>legacy_v1.toml</code>, <code>changelog_v1.md</code>), and exact Unicode
            code-point vs. UTF-8 byte offsets
          </p>
        </div>

        <div className="flex items-center gap-2 font-mono text-xs">
          <span className="rounded-md bg-emerald-50 px-2 py-1 font-semibold text-emerald-800">
            {activeHitsCount} active hits
          </span>
          <span className="rounded-md bg-amber-50 px-2 py-1 font-semibold text-amber-900">
            {decoyHitsCount} decoy hits
          </span>
        </div>
      </div>

      {/* Search Input & Controls */}
      <div className="mt-3.5 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[260px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search synthetic repository files"
            placeholder="Search terms across all 12 files (e.g. max_retries, Café, SAML)..."
            className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />
        </div>

        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={caseSensitive}
            onChange={(e) => setCaseSensitive(e.target.checked)}
            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
          />
          Case-sensitive
        </label>

        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={excludeLegacyDecoys}
            onChange={(e) => setExcludeLegacyDecoys(e.target.checked)}
            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
          />
          Filter out v1 decoys
        </label>
      </div>

      {/* Quick Presets */}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="font-medium text-slate-500">Presets:</span>
        {PRESET_QUERIES.map((p) => (
          <button
            key={p.query}
            type="button"
            onClick={() => setQuery(p.query)}
            className={`rounded-md border px-2 py-0.5 font-mono text-[11px] transition ${
              query === p.query
                ? 'border-indigo-500 bg-indigo-50 font-semibold text-indigo-900'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300 hover:bg-white'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Hits Table */}
      <div className="code-scroll mt-3.5 max-h-64 overflow-auto rounded-xl border border-slate-200">
        {hits.length === 0 ? (
          <div className="bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
            No matches for <code className="font-mono font-semibold">{query || '(empty)'}</code>.
          </div>
        ) : (
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">File &amp; Line</th>
                <th className="px-3 py-2">Matched Line</th>
                <th className="px-3 py-2">Code-Point Span</th>
                <th className="px-3 py-2">UTF-8 Bytes</th>
                <th className="px-3 py-2 text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
              {hits.map((hit, idx) => (
                <tr
                  key={`${hit.path}-${hit.startCp}-${idx}`}
                  className={hit.isLegacyDecoy ? 'bg-amber-50/45' : 'bg-white hover:bg-slate-50'}
                >
                  <td className="whitespace-nowrap px-3 py-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-slate-900">
                        {hit.path}:L{hit.lineNumber}
                      </span>
                      {hit.isLegacyDecoy && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 font-sans text-[9px] font-bold text-amber-900">
                          <AlertTriangle className="h-2.5 w-2.5" />
                          V1 DECOY
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="max-w-md truncate px-3 py-2 text-slate-700" title={hit.lineText}>
                    {hit.lineText.trim()}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 font-semibold text-emerald-800">
                    [{hit.startCp}, {hit.endCp})
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <span
                      className={
                        hit.hasUtf8Drift
                          ? 'rounded bg-rose-50 px-1.5 py-0.5 font-semibold text-rose-800'
                          : 'text-slate-500'
                      }
                    >
                      [{hit.utf8StartByte}, {hit.utf8EndByte})
                      {hit.hasUtf8Drift ? ' (drift)' : ''}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => onOpenFileInViewer(hit.path)}
                      className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-2 py-0.5 font-sans text-[10px] font-semibold text-slate-700 hover:bg-indigo-100 hover:text-indigo-900"
                    >
                      Open
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
