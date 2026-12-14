import { ClipboardList } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AdminAuditLog } from '../../types/championship';
import { formatTimestamp } from './adminUtils';

interface AdminAuditTabProps {
  auditLogs: AdminAuditLog[];
}

export function AdminAuditTab({ auditLogs }: AdminAuditTabProps) {
  const [search, setSearch] = useState('');
  const [entityFilter, setEntityFilter] = useState('all');

  const entityTypes = useMemo(() => {
    const set = new Set<string>();
    for (const log of auditLogs) {
      if (log.entityType) set.add(log.entityType);
    }
    return Array.from(set).sort();
  }, [auditLogs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (entityFilter !== 'all' && log.entityType !== entityFilter) return false;
      if (!q) return true;
      return (
        log.actorEmail.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q) ||
        log.entityId.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, search, entityFilter]);

  return (
    <div className="space-y-6 text-xs">
      <div className="studio-panel p-6 rounded-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-medium text-amber-400">
              <ClipboardList className="w-4 h-4" />
              <span>Auditoria & Histórico Administrativo</span>
            </div>
            <h2 className="font-display text-xl font-bold text-white">
              Registro de Ações no Campeonato
            </h2>
            <p className="text-zinc-400">
              Todas as alterações salvas no PostgreSQL (configurações, votação, sorteios, chat,
              cargos e punições) ficam registradas aqui com data e autor.
            </p>
          </div>
          <span className="font-mono-tabular text-zinc-400 shrink-0">
            {filtered.length} registro(s)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por resumo, ação ou e-mail do admin..."
            className="w-full sm:w-80 min-h-[40px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
          />
          <select
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
            aria-label="Filtrar por tipo de registro"
            className="min-h-[40px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200"
          >
            <option value="all">Todas as áreas</option>
            {entityTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        {filtered.length === 0 ? (
          <p className="text-zinc-500 py-8 text-center">
            Nenhum evento de auditoria encontrado neste filtro.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="border-b border-zinc-800 text-zinc-500 bg-[#08080a]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Data / Hora</th>
                  <th className="px-4 py-2.5 font-medium">Administrador</th>
                  <th className="px-4 py-2.5 font-medium">Ação</th>
                  <th className="px-4 py-2.5 font-medium">Resumo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {filtered.map((log) => (
                  <tr key={log.id} className="hover:bg-[#121216]">
                    <td className="px-4 py-3 font-mono-tabular text-zinc-400 whitespace-nowrap">
                      {formatTimestamp(log.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-zinc-300 whitespace-nowrap">{log.actorEmail}</td>
                    <td className="px-4 py-3 font-mono-tabular text-amber-300 whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="px-4 py-3 text-zinc-200">{log.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
