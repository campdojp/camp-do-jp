import {
  Activity,
  AlertTriangle,
  Download,
  Filter,
  GitCompare,
  Network,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Timer,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchVoteForensics } from '../../services/adminApiClient';
import type { VoteForensicsReport } from '../../types/championship';
import { summarizeUserAgent } from '../../utils/voteForensics';
import { formatTimestamp } from './adminUtils';

type ForensicsTab = 'candidates' | 'cross' | 'clusters' | 'ledger';

function escapeCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = String(raw ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

function formatDurationSeconds(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return '—';
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

export function AdminVoteForensicsPanel() {
  const [report, setReport] = useState<VoteForensicsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scope, setScope] = useState<string>('auto');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [activeTab, setActiveTab] = useState<ForensicsTab>('candidates');
  const hasAutoPickedScopeRef = useRef(false);

  const loadReport = useCallback(
    async (targetScope: string, targetSearch: string) => {
      setLoading(true);
      setError(null);
      try {
        const apiScope = targetScope === 'auto' ? 'all' : targetScope;
        const data = await fetchVoteForensics({
          scope: apiScope,
          search: targetSearch,
        });

        // On very first load, if Quartas has votes, focus Quartas immediately; otherwise Knockout or All.
        if (targetScope === 'auto' && !hasAutoPickedScopeRef.current) {
          hasAutoPickedScopeRef.current = true;
          const hasQuarterfinals = data.contestOptions.some(
            (opt) => opt.stageCategory === 'quarterfinals' && opt.totalVotes > 0,
          );
          const hasKnockout = data.contestOptions.some(
            (opt) => opt.stageCategory !== 'groups' && opt.totalVotes > 0,
          );
          const preferredScope = hasQuarterfinals
            ? 'quarterfinals'
            : hasKnockout
              ? 'knockout'
              : 'all';
          if (preferredScope !== 'all') {
            setScope(preferredScope);
            const focused = await fetchVoteForensics({
              scope: preferredScope,
              search: targetSearch,
            });
            setReport(focused);
            return;
          }
          setScope('all');
        }

        setReport(data);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Não foi possível carregar a auditoria de IPs e correlação de votos.',
        );
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadReport(scope, appliedSearch);
  }, [loadReport, scope, appliedSearch]);

  const handleSelectScope = (nextScope: string) => {
    hasAutoPickedScopeRef.current = true;
    setScope(nextScope);
  };

  const handleApplySearch = (nextSearch: string) => {
    setSearchInput(nextSearch);
    setAppliedSearch(nextSearch.trim());
  };

  const drillIntoLedger = (query: string) => {
    setSearchInput(query);
    setAppliedSearch(query.trim());
    setActiveTab('ledger');
  };

  const handleExportCsv = () => {
    if (!report || report.ledger.length === 0) return;
    const headers = [
      'Disputa',
      'Fase',
      'Editor Votado',
      'IP',
      'Sub-rede',
      'Dispositivo',
      'Voter ID',
      'UUID',
      'Total Disputas do Votante',
      'Votos Mesmo IP no Confronto',
      'Intervalo Voto Anterior (s)',
      'Sinais',
      'Horario',
    ];
    const rows = report.ledger.map((row) => [
      escapeCsvCell(row.contestLabel),
      escapeCsvCell(row.stageLabel),
      escapeCsvCell(row.participantName),
      escapeCsvCell(row.voterIp || 'Sem IP historico'),
      escapeCsvCell(row.voterIpPrefix || ''),
      escapeCsvCell(row.deviceLabel),
      escapeCsvCell(row.voterId),
      escapeCsvCell(row.userUuid),
      escapeCsvCell(row.voterTotalContests),
      escapeCsvCell(row.ipSameContestVotes),
      escapeCsvCell(row.gapFromPrevSameCandidateSec ?? ''),
      escapeCsvCell(row.flags.join('; ')),
      escapeCsvCell(row.updatedAt || row.createdAt),
    ]);
    const csv = [headers.map((h) => escapeCsvCell(h)).join(','), ...rows.map((r) => r.join(','))].join(
      '\n',
    );
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `campjp-auditoria-votos-${report.scope}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const stageCounts = useMemo(() => {
    if (!report) return new Map<string, number>();
    const map = new Map<string, number>();
    for (const opt of report.contestOptions) {
      map.set(opt.stageCategory, (map.get(opt.stageCategory) || 0) + opt.totalVotes);
    }
    return map;
  }, [report]);

  const effectiveScope = scope === 'auto' ? report?.scope || 'all' : scope;

  const subTabs: Array<{ id: ForensicsTab; label: string; count: number; icon: typeof Activity }> = [
    {
      id: 'candidates',
      label: 'Raio-X por Editor',
      count: report?.candidateSummaries.length || 0,
      icon: ShieldAlert,
    },
    {
      id: 'cross',
      label: 'Correlação Entre Confrontos',
      count: report?.crossMatchupLinks.length || 0,
      icon: GitCompare,
    },
    {
      id: 'clusters',
      label: 'IPs Repetidos & Rajadas',
      count:
        (report?.ipClusters.length || 0) +
        (report?.subnetClusters.length || 0) +
        (report?.burstEvents.length || 0),
      icon: Network,
    },
    {
      id: 'ledger',
      label: 'Registro Completo com IP',
      count: report?.matchedLedgerTotal || 0,
      icon: Filter,
    },
  ];

  return (
    <div className="space-y-5 text-xs">
      {/* Header + Toolbar */}
      <div className="studio-panel p-5 sm:p-6 rounded-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/[0.08] pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-medium text-amber-400">
              <Network className="w-4 h-4 shrink-0" />
              <span>Auditoria Forense · IPs, Rajadas & Correlação entre Confrontos</span>
            </div>
            <h3 className="font-display text-lg font-bold text-white">
              Rastreamento de Movimentação Suspeita na Votação
            </h3>
            <p className="text-zinc-400 max-w-3xl leading-relaxed">
              Cruza endereços IP, sub-redes (/24), dispositivos, rajadas em segundos, votos isolados
              de apenas 1 disputa e sobreposição de votantes entre confrontos diferentes.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadReport(effectiveScope, appliedSearch)}
              className="min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 rounded-sm border border-zinc-700 bg-[#121216] hover:border-zinc-500 text-zinc-200 font-medium disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Atualizar Dados</span>
            </button>
            <button
              type="button"
              disabled={!report || report.ledger.length === 0}
              onClick={handleExportCsv}
              className="min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 rounded-sm border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 font-semibold disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar CSV</span>
            </button>
          </div>
        </div>

        {/* Honest Transparency Banner about Legacy Historical Votes vs Live IP Capture */}
        {report && report.legacyVotesWithoutIpCount > 0 && (
          <div className="rounded-sm border border-amber-500/35 bg-amber-950/20 px-4 py-3 flex items-start gap-3 text-zinc-200 leading-relaxed">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-amber-200">
                Coleta de IP ativada agora ·{' '}
                <span className="font-mono-tabular">
                  {report.votesWithIpCount}/{report.scopeVotesCount}
                </span>{' '}
                votos neste recorte possuem IP salvo
              </p>
              <p className="text-zinc-300">
                <strong className="text-white font-mono-tabular">
                  {report.legacyVotesWithoutIpCount}
                </strong>{' '}
                voto(s) foram gravados antes da ativação do log de IP no banco, portanto aparecem
                como <span className="text-zinc-400 font-mono-tabular">Sem IP histórico</span>. Mesmo
                para esses votos antigos, todas as{' '}
                <strong className="text-white">
                  rajadas por segundo, votos isolados de 1 disputa e correlação de mesmo
                  dispositivo (voterId) entre confrontos
                </strong>{' '}
                já estão 100% analisadas abaixo. Todo novo voto a partir de agora registra IP,
                sub-rede (/24) e navegador.
              </p>
            </div>
          </div>
        )}

        {/* Scope Buttons + Matchup Select + Search */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'quarterfinals', label: 'Quartas', count: stageCounts.get('quarterfinals') },
                { id: 'round_of_16', label: 'Oitavas', count: stageCounts.get('round_of_16') },
                { id: 'semifinals', label: 'Semifinais', count: stageCounts.get('semifinals') },
                { id: 'final', label: 'Final', count: stageCounts.get('final') },
                { id: 'groups', label: 'Grupos', count: stageCounts.get('groups') },
                { id: 'knockout', label: 'Todo Mata-Mata', count: undefined },
                { id: 'all', label: 'Tudo', count: report?.totalVotesInDb },
              ] as const
            ).map((btn) => {
              const active = effectiveScope === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => handleSelectScope(btn.id)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-sm border font-medium transition-colors ${
                    active
                      ? 'border-amber-400 bg-amber-400/15 text-amber-200'
                      : 'border-zinc-800 bg-[#111216] text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                  }`}
                >
                  <span>{btn.label}</span>
                  {typeof btn.count === 'number' && btn.count > 0 && (
                    <span className="ml-1.5 font-mono-tabular text-[11px] opacity-80">
                      ({btn.count})
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={
                report?.contestOptions.some((o) => o.id === effectiveScope) ? effectiveScope : ''
              }
              onChange={(e) => handleSelectScope(e.target.value || 'all')}
              aria-label="Selecionar confronto específico"
              className="min-h-[40px] px-3 py-1.5 bg-[#111216] border border-zinc-800 rounded-sm text-zinc-200"
            >
              <option value="">Confronto específico...</option>
              {(report?.contestOptions || []).map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.stage} · {opt.label} ({opt.totalVotes} votos)
                </option>
              ))}
            </select>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setAppliedSearch(searchInput.trim());
              }}
              className="relative flex items-center"
            >
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 pointer-events-none" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  if (!e.target.value.trim() && appliedSearch) {
                    setAppliedSearch('');
                  }
                }}
                placeholder="Filtrar editor, IP, sub-rede ou ID..."
                className="w-60 sm:w-64 min-h-[40px] pl-8 pr-8 py-1.5 bg-[#111216] border border-zinc-800 rounded-sm text-white placeholder:text-zinc-500"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => handleApplySearch('')}
                  aria-label="Limpar busca"
                  className="absolute right-2 text-zinc-400 hover:text-white p-1"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </form>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-sm border border-red-900/60 bg-red-950/30 p-4 text-red-200 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadReport(effectiveScope, appliedSearch)}
            className="px-3 py-1.5 rounded-sm bg-red-900/40 hover:bg-red-900/60 text-white font-semibold"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {/* 4 Telemetry KPIs */}
      {report && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="studio-panel p-4 rounded-sm space-y-1">
            <div className="flex items-center justify-between text-zinc-400">
              <span>Votos Analisados</span>
              <Activity className="w-3.5 h-3.5 text-amber-400" />
            </div>
            <p className="font-mono-tabular text-xl font-bold text-white">
              {report.scopeVotesCount}
            </p>
            <p className="text-[11px] text-zinc-500 font-mono-tabular">
              {report.votesWithIpCount} com IP · {report.uniqueVoterIdsInScope} IDs únicos
            </p>
          </div>

          <div
            className={`studio-panel p-4 rounded-sm space-y-1 ${
              report.sameContestIpDuplicateVotes > 0 ? 'border-red-900/60 bg-red-950/15' : ''
            }`}
          >
            <div className="flex items-center justify-between text-zinc-400">
              <span>Mesmo IP na Disputa</span>
              <ShieldAlert
                className={`w-3.5 h-3.5 ${
                  report.sameContestIpDuplicateVotes > 0 ? 'text-red-400' : 'text-emerald-400'
                }`}
              />
            </div>
            <p
              className={`font-mono-tabular text-xl font-bold ${
                report.sameContestIpDuplicateVotes > 0 ? 'text-red-300' : 'text-white'
              }`}
            >
              {report.sameContestIpDuplicateVotes}
            </p>
            <p className="text-[11px] text-zinc-500 font-mono-tabular">
              {report.uniqueIpsInScope} IPs distintos · {report.ipClusters.length} IP(s) repetido(s)
            </p>
          </div>

          <div className="studio-panel p-4 rounded-sm space-y-1">
            <div className="flex items-center justify-between text-zinc-400">
              <span>Votos Isolados (1 Disputa)</span>
              <Users className="w-3.5 h-3.5 text-amber-400" />
            </div>
            <p className="font-mono-tabular text-xl font-bold text-white">
              {report.isolatedVotersCount}{' '}
              <span className="text-xs font-normal text-zinc-400">
                ({report.isolatedVotersPct.toFixed(1)}%)
              </span>
            </p>
            <p className="text-[11px] text-zinc-500">
              Votaram só em 1 confronto no torneio todo
            </p>
          </div>

          <div
            className={`studio-panel p-4 rounded-sm space-y-1 ${
              report.burstEventsCount > 0 ? 'border-amber-700/50 bg-amber-950/10' : ''
            }`}
          >
            <div className="flex items-center justify-between text-zinc-400">
              <span>Rajadas (≥3 votos ≤90s)</span>
              <Timer
                className={`w-3.5 h-3.5 ${
                  report.burstEventsCount > 0 ? 'text-amber-400' : 'text-zinc-500'
                }`}
              />
            </div>
            <p className="font-mono-tabular text-xl font-bold text-white">
              {report.burstEventsCount}
            </p>
            <p className="text-[11px] text-zinc-500">
              {report.crossMatchupLinks.length} ligação(ões) entre confrontos
            </p>
          </div>
        </div>
      )}

      {/* Sub-navigation inside Forensics */}
      <div className="border-b border-white/[0.08] flex items-center gap-1 overflow-x-auto">
        {subTabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2.5 border-b-2 font-semibold whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'border-amber-400 text-white'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? 'text-amber-400' : ''}`} />
              <span>{t.label}</span>
              <span className="font-mono-tabular text-[11px] text-zinc-500">({t.count})</span>
            </button>
          );
        })}
      </div>

      {/* Loading skeleton */}
      {loading && !report && (
        <div className="studio-panel p-8 rounded-sm text-center text-zinc-400">
          Analisando votos, IPs, rajadas e cruzamentos entre confrontos...
        </div>
      )}

      {/* TAB 1: RAIO-X POR EDITOR */}
      {report && activeTab === 'candidates' && (
        <div className="studio-panel rounded-sm overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h4 className="font-display text-sm font-bold text-white">
                Comportamento por Editor & Confronto
              </h4>
              <p className="text-[11px] text-zinc-400">
                Ordenado por índice de concentração (rajadas, IPs repetidos e % de votos isolados em
                apenas 1 confronto).
              </p>
            </div>
          </div>

          {report.candidateSummaries.length === 0 ? (
            <p className="p-8 text-center text-zinc-500">
              Nenhum voto encontrado para este recorte.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-[#08080a] border-b border-zinc-800 text-zinc-500">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Disputa / Editor</th>
                    <th className="px-3 py-2.5 font-medium text-right">Votos</th>
                    <th className="px-3 py-2.5 font-medium text-right">Isolados (1 disp.)</th>
                    <th className="px-3 py-2.5 font-medium text-right">Pico 60s / 5m</th>
                    <th className="px-3 py-2.5 font-medium text-right">Menor Gap</th>
                    <th className="px-3 py-2.5 font-medium text-right">IPs / Rep.</th>
                    <th className="px-4 py-2.5 font-medium">Sinais Detectados</th>
                    <th className="px-4 py-2.5 font-medium text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {report.candidateSummaries.map((c) => {
                    const riskClass =
                      c.anomalyScore >= 45
                        ? 'text-red-300 border-red-900/60 bg-red-950/20'
                        : c.anomalyScore >= 20
                          ? 'text-amber-300 border-amber-800/50 bg-amber-950/15'
                          : 'text-emerald-300 border-emerald-900/50 bg-emerald-950/15';
                    return (
                      <tr
                        key={`${c.contestId}_${c.participantId}`}
                        className="hover:bg-[#121216]"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-1.5 py-0.5 border rounded-sm font-mono-tabular text-[10px] font-semibold ${riskClass}`}
                            >
                              {c.anomalyScore}
                            </span>
                            <div>
                              <p className="font-semibold text-white">{c.participantName}</p>
                              <p className="text-[11px] text-zinc-400">
                                {c.stageLabel} · {c.contestLabel}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono-tabular whitespace-nowrap">
                          <span className="font-semibold text-white">{c.totalVotes}</span>{' '}
                          <span className="text-zinc-500">({c.sharePct.toFixed(1)}%)</span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono-tabular whitespace-nowrap">
                          <span
                            className={
                              c.isolatedRatePct >= 65 ? 'text-amber-300 font-semibold' : 'text-zinc-200'
                            }
                          >
                            {c.isolatedSingleContestVotes} ({c.isolatedRatePct.toFixed(0)}%)
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono-tabular text-zinc-200 whitespace-nowrap">
                          {c.peak60sVotes} / {c.peak5mVotes}
                        </td>
                        <td className="px-3 py-3 text-right font-mono-tabular text-zinc-300 whitespace-nowrap">
                          {formatDurationSeconds(c.minGapSeconds)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono-tabular whitespace-nowrap">
                          {c.votesWithIp === 0 ? (
                            <span className="text-zinc-500">Sem IP</span>
                          ) : (
                            <span className={c.sharedIpVotes > 0 ? 'text-red-300 font-semibold' : 'text-zinc-200'}>
                              {c.uniqueIps} IPs{c.sharedIpVotes > 0 ? ` · ${c.sharedIpVotes} rep.` : ''}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {c.anomalyReasons.length === 0 ? (
                            <span className="inline-flex items-center gap-1 text-emerald-400/90">
                              <ShieldCheck className="w-3.5 h-3.5" />
                              Distribuição normal
                            </span>
                          ) : (
                            <ul className="space-y-0.5 text-zinc-300">
                              {c.anomalyReasons.map((r, idx) => (
                                <li key={idx} className="leading-snug">
                                  • {r}
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => drillIntoLedger(c.participantName)}
                            className="px-2.5 py-1.5 rounded-sm border border-zinc-700 bg-[#121216] hover:border-amber-400 text-zinc-200 font-medium"
                          >
                            Ver votos
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: CORRELAÇÃO ENTRE CONFRONTOS */}
      {report && activeTab === 'cross' && (
        <div className="studio-panel rounded-sm overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/[0.08]">
            <h4 className="font-display text-sm font-bold text-white">
              Correlação de Votantes Entre Confrontos Diferentes
            </h4>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              Mostra quantos dispositivos (<span className="font-mono-tabular">voterId</span>) e
              IPs que votaram em um editor neste recorte também votaram juntos em outro confronto do
              campeonato.
            </p>
          </div>

          {report.crossMatchupLinks.length === 0 ? (
            <p className="p-8 text-center text-zinc-500">
              Nenhuma sobreposição mínima (≥ 2 dispositivos em comum ou ≥ 1 IP em comum) encontrada
              entre confrontos diferentes para este filtro.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-[#08080a] border-b border-zinc-800 text-zinc-500">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Editor Analisado</th>
                    <th className="px-4 py-2.5 font-medium">Também Votaram Em</th>
                    <th className="px-3 py-2.5 font-medium text-right">Dispositivos em Comum</th>
                    <th className="px-3 py-2.5 font-medium text-right">IPs em Comum</th>
                    <th className="px-4 py-2.5 font-medium text-right">% da Base do Editor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {report.crossMatchupLinks.map((link, i) => (
                    <tr
                      key={`${link.sourceContestId}_${link.sourceParticipantId}_${link.targetContestId}_${link.targetParticipantId}_${i}`}
                      className="hover:bg-[#121216]"
                    >
                      <td className="px-4 py-3">
                        <p className="font-semibold text-white">{link.sourceParticipantName}</p>
                        <p className="text-[11px] text-zinc-400">
                          {link.sourceContestLabel} ({link.sourceVotes} votos)
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-amber-300">
                          {link.targetParticipantName}
                        </p>
                        <p className="text-[11px] text-zinc-400">{link.targetContestLabel}</p>
                      </td>
                      <td className="px-3 py-3 text-right font-mono-tabular font-semibold text-white">
                        {link.sharedVoterIds}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-tabular">
                        <span
                          className={
                            link.sharedIps > 0 ? 'text-amber-300 font-semibold' : 'text-zinc-500'
                          }
                        >
                          {link.sharedIps}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono-tabular text-zinc-200">
                        {link.overlapPctOfSource.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: IPS REPETIDOS, SUB-REDES & RAJADAS */}
      {report && activeTab === 'clusters' && (
        <div className="space-y-5">
          {/* IP Clusters */}
          <div className="studio-panel rounded-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.08]">
              <h4 className="font-display text-sm font-bold text-white">
                Endereços IP com Múltiplos Votos ({report.ipClusters.length})
              </h4>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                IPs que aparecem em 2 ou mais votos. Risco alto quando o mesmo IP vota mais de 1 vez
                na mesma disputa usando navegadores/anônimos diferentes.
              </p>
            </div>

            {report.ipClusters.length === 0 ? (
              <p className="p-6 text-center text-zinc-500">
                {report.votesWithIpCount === 0
                  ? 'Nenhum voto com IP gravado neste recorte ainda (a captura de IP passa a valer a partir de agora).'
                  : 'Nenhum IP repetido detectado neste recorte.'}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-[#08080a] border-b border-zinc-800 text-zinc-500">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">IP / Sub-rede</th>
                      <th className="px-3 py-2.5 font-medium text-right">Votos</th>
                      <th className="px-3 py-2.5 font-medium text-right">IDs / Apar.</th>
                      <th className="px-3 py-2.5 font-medium text-right">Dupl. Mesma Disputa</th>
                      <th className="px-4 py-2.5 font-medium">Para Quem Votou</th>
                      <th className="px-4 py-2.5 font-medium">Dispositivos</th>
                      <th className="px-4 py-2.5 font-medium text-right">Rastrear</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {report.ipClusters.map((cluster) => (
                      <tr key={cluster.ip} className="hover:bg-[#121216]">
                        <td className="px-4 py-3 font-mono-tabular">
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-1.5 py-0.5 border rounded-sm text-[10px] font-semibold uppercase ${
                                cluster.riskLevel === 'high'
                                  ? 'text-red-300 border-red-900/60 bg-red-950/25'
                                  : cluster.riskLevel === 'medium'
                                    ? 'text-amber-300 border-amber-800/50 bg-amber-950/20'
                                    : 'text-zinc-300 border-zinc-700 bg-zinc-900'
                              }`}
                            >
                              {cluster.riskLevel === 'high'
                                ? 'Alto'
                                : cluster.riskLevel === 'medium'
                                  ? 'Atenção'
                                  : 'Normal'}
                            </span>
                            <div>
                              <p className="text-white font-semibold">{cluster.ip}</p>
                              <p className="text-[11px] text-zinc-500">{cluster.ipPrefix}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono-tabular font-semibold text-white">
                          {cluster.totalVotes}
                        </td>
                        <td className="px-3 py-3 text-right font-mono-tabular text-zinc-300">
                          {cluster.distinctVoterIds} IDs · {cluster.distinctDevices} SO
                        </td>
                        <td className="px-3 py-3 text-right font-mono-tabular">
                          <span
                            className={
                              cluster.sameContestDuplicates > 0
                                ? 'text-red-300 font-semibold'
                                : 'text-zinc-400'
                            }
                          >
                            {cluster.sameContestDuplicates > 0
                              ? `+${cluster.sameContestDuplicates} extra(s)`
                              : '0'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-zinc-200">
                          <div className="flex flex-wrap gap-1.5">
                            {cluster.candidatesBreakdown.map((b) => (
                              <span
                                key={`${b.contestId}_${b.participantId}`}
                                className="px-2 py-0.5 rounded-sm border border-zinc-800 bg-[#0d0e12] text-[11px]"
                              >
                                <strong className="text-amber-300">{b.participantName}</strong>{' '}
                                <span className="text-zinc-400">
                                  ({b.contestLabel}: {b.votes}x)
                                </span>
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-zinc-400">
                          {cluster.deviceLabels.join(', ')}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => drillIntoLedger(cluster.ip)}
                            className="px-2.5 py-1.5 rounded-sm border border-zinc-700 bg-[#121216] hover:border-amber-400 text-zinc-200 font-medium"
                          >
                            Rastrear IP
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Subnets /24 */}
          {report.subnetClusters.length > 0 && (
            <div className="studio-panel rounded-sm overflow-hidden">
              <div className="px-5 py-3.5 border-b border-white/[0.08]">
                <h4 className="font-display text-sm font-bold text-white">
                  Sub-redes (/24) Concentradas ({report.subnetClusters.length})
                </h4>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  Agrupa IPs da mesma faixa local ou provedor/operadora (útil para identificar
                  vários celulares no mesmo Wi-Fi ou rotação de IP).
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-[#08080a] border-b border-zinc-800 text-zinc-500">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Sub-rede</th>
                      <th className="px-3 py-2.5 font-medium text-right">Votos</th>
                      <th className="px-3 py-2.5 font-medium text-right">IPs Únicos</th>
                      <th className="px-3 py-2.5 font-medium text-right">Dispositivos</th>
                      <th className="px-4 py-2.5 font-medium">Principais Editores</th>
                      <th className="px-4 py-2.5 font-medium text-right">Rastrear</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {report.subnetClusters.map((sub) => (
                      <tr key={sub.ipPrefix} className="hover:bg-[#121216]">
                        <td className="px-4 py-3 font-mono-tabular font-semibold text-white">
                          {sub.ipPrefix}
                        </td>
                        <td className="px-3 py-3 text-right font-mono-tabular text-white">
                          {sub.totalVotes}
                        </td>
                        <td className="px-3 py-3 text-right font-mono-tabular text-zinc-300">
                          {sub.uniqueIps}
                        </td>
                        <td className="px-3 py-3 text-right font-mono-tabular text-zinc-300">
                          {sub.distinctVoterIds}
                        </td>
                        <td className="px-4 py-3 text-zinc-300">
                          {sub.topCandidates
                            .map((t) => `${t.participantName} (${t.contestLabel}: ${t.votes})`)
                            .join(' · ')}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => drillIntoLedger(sub.ipPrefix)}
                            className="px-2.5 py-1.5 rounded-sm border border-zinc-700 bg-[#121216] hover:border-amber-400 text-zinc-200 font-medium"
                          >
                            Filtrar Faixa
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Timing Bursts */}
          <div className="studio-panel rounded-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.08]">
              <h4 className="font-display text-sm font-bold text-white">
                Rajadas Temporais ({report.burstEvents.length})
              </h4>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                Blocos de 3 ou mais votos seguidos no mesmo editor com intervalo de até 90 segundos
                entre cada voto (analisado em 100% do histórico do banco).
              </p>
            </div>
            {report.burstEvents.length === 0 ? (
              <p className="p-6 text-center text-zinc-500">
                Nenhuma rajada rápida detectada neste recorte.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-[#08080a] border-b border-zinc-800 text-zinc-500">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Disputa / Editor</th>
                      <th className="px-3 py-2.5 font-medium text-right">Votos na Rajada</th>
                      <th className="px-3 py-2.5 font-medium text-right">Duração / Média</th>
                      <th className="px-3 py-2.5 font-medium text-right">Votos Isolados</th>
                      <th className="px-3 py-2.5 font-medium text-right">IPs na Rajada</th>
                      <th className="px-4 py-2.5 font-medium text-right">Janela</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {report.burstEvents.map((b) => (
                      <tr key={b.id} className="hover:bg-[#121216]">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-amber-300">{b.participantName}</p>
                          <p className="text-[11px] text-zinc-400">{b.contestLabel}</p>
                        </td>
                        <td className="px-3 py-3 text-right font-mono-tabular font-semibold text-white">
                          {b.voteCount} votos
                        </td>
                        <td className="px-3 py-3 text-right font-mono-tabular text-zinc-300">
                          {formatDurationSeconds(b.durationSeconds)} · ~{b.avgGapSeconds}s/voto
                        </td>
                        <td className="px-3 py-3 text-right font-mono-tabular text-zinc-200">
                          {b.isolatedVotersInBurst}/{b.voteCount}
                        </td>
                        <td className="px-3 py-3 text-right font-mono-tabular text-zinc-400">
                          {b.votesWithIpInBurst === 0
                            ? 'Histórico'
                            : `${b.uniqueIpsInBurst} IP(s) / ${b.votesWithIpInBurst}`}
                        </td>
                        <td className="px-4 py-3 text-right font-mono-tabular text-zinc-400 whitespace-nowrap">
                          {formatTimestamp(b.startedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: REGISTRO COMPLETO COM IP */}
      {report && activeTab === 'ledger' && (
        <div className="studio-panel rounded-sm overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h4 className="font-display text-sm font-bold text-white">
                Linha do Tempo de Votos ({report.matchedLedgerTotal})
              </h4>
              <p className="text-[11px] text-zinc-400">
                Clique em qualquer IP ou sub-rede para filtrar todos os votos originados dele.
                {report.matchedLedgerTotal > report.ledger.length && (
                  <span className="ml-1 text-amber-300">
                    Exibindo os {report.ledger.length} mais recentes.
                  </span>
                )}
              </p>
            </div>
            {appliedSearch && (
              <button
                type="button"
                onClick={() => handleApplySearch('')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm border border-amber-500/40 bg-amber-500/10 text-amber-200 font-medium"
              >
                <X className="w-3.5 h-3.5" />
                <span>Filtro ativo: "{appliedSearch}"</span>
              </button>
            )}
          </div>

          {report.ledger.length === 0 ? (
            <p className="p-8 text-center text-zinc-500">
              Nenhum voto encontrado para esse filtro.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-[#08080a] border-b border-zinc-800 text-zinc-500">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Disputa / Editor</th>
                    <th className="px-3 py-2.5 font-medium">IP / Sub-rede</th>
                    <th className="px-3 py-2.5 font-medium">Dispositivo</th>
                    <th className="px-3 py-2.5 font-medium">Votante</th>
                    <th className="px-3 py-2.5 font-medium text-right">Gap</th>
                    <th className="px-3 py-2.5 font-medium">Sinais</th>
                    <th className="px-4 py-2.5 font-medium text-right">Horário</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {report.ledger.map((row) => (
                    <tr key={row.id} className="hover:bg-[#121216]">
                      <td className="px-4 py-2.5">
                        <p className="font-semibold text-white">{row.participantName}</p>
                        <p className="text-[11px] text-zinc-400">
                          {row.contestLabel} · {row.stageLabel}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 font-mono-tabular whitespace-nowrap">
                        {row.voterIp ? (
                          <div className="space-y-0.5">
                            <button
                              type="button"
                              onClick={() => handleApplySearch(row.voterIp)}
                              className={`text-left hover:underline ${
                                row.ipSameContestVotes > 1
                                  ? 'text-red-300 font-semibold'
                                  : row.ipTotalVotes > 1
                                    ? 'text-amber-300'
                                    : 'text-zinc-200'
                              }`}
                            >
                              {row.voterIp}
                            </button>
                            {row.voterIpPrefix && (
                              <button
                                type="button"
                                onClick={() => handleApplySearch(row.voterIpPrefix)}
                                className="block text-[10px] text-zinc-500 hover:text-zinc-300"
                              >
                                {row.voterIpPrefix}
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-zinc-500">Sem IP histórico</span>
                        )}
                      </td>
                      <td
                        className="px-3 py-2.5 text-zinc-300 whitespace-nowrap"
                        title={row.userAgent || 'User-Agent não registrado neste voto'}
                      >
                        {row.userAgent ? summarizeUserAgent(row.userAgent) : '—'}
                      </td>
                      <td className="px-3 py-2.5 font-mono-tabular whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleApplySearch(row.voterId)}
                          className="text-zinc-300 hover:text-amber-300 hover:underline"
                          title={`ID completo: ${row.voterId}`}
                        >
                          {row.voterIdShort}
                        </button>
                        <span className="block text-[10px] text-zinc-500">
                          {row.voterTotalContests} disputa(s)
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-tabular text-zinc-400 whitespace-nowrap">
                        {formatDurationSeconds(row.gapFromPrevSameCandidateSec)}
                      </td>
                      <td className="px-3 py-2.5">
                        {row.flags.length === 0 ? (
                          <span className="text-zinc-500">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {row.flags.map((flag, i) => (
                              <span
                                key={i}
                                className={`px-1.5 py-0.5 rounded-sm border text-[10px] whitespace-nowrap ${
                                  flag.includes('Mesmo IP no confronto')
                                    ? 'border-red-900/60 bg-red-950/30 text-red-300 font-semibold'
                                    : flag.includes('Rajada') || flag.includes('IP em')
                                      ? 'border-amber-800/60 bg-amber-950/25 text-amber-300'
                                      : 'border-zinc-800 bg-zinc-900 text-zinc-400'
                                }`}
                              >
                                {flag}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-tabular text-zinc-400 whitespace-nowrap">
                        {formatTimestamp(row.updatedAt || row.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
