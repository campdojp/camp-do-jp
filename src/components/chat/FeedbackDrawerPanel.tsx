import {
  CheckCircle2,
  Inbox,
  MessageSquarePlus,
  Send,
  Trash2,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  deleteAdminFeedback,
  fetchAdminFeedback,
  markAdminFeedbackRead,
} from '../../services/adminApiClient';
import { submitSiteFeedback } from '../../services/communityService';
import type { FeedbackCategory, SiteFeedbackItem } from '../../types/championship';

interface FeedbackDrawerPanelProps {
  isAdmin: boolean;
  defaultAuthor?: string;
  embedded?: boolean;
  onUnreadChange?: (count: number) => void;
}

const CATEGORIES: Array<{ id: FeedbackCategory; label: string }> = [
  { id: 'ideia', label: 'Ideia' },
  { id: 'bug', label: 'Bug' },
  { id: 'elogio', label: 'Elogio' },
  { id: 'outro', label: 'Outro' },
];

function formatFeedbackTime(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return 'agora';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

export function FeedbackDrawerPanel({
  isAdmin,
  defaultAuthor = '',
  embedded = false,
  onUnreadChange,
}: FeedbackDrawerPanelProps) {
  const [authorName, setAuthorName] = useState(defaultAuthor);
  const [category, setCategory] = useState<FeedbackCategory>('ideia');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sentOk, setSentOk] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [adminItems, setAdminItems] = useState<SiteFeedbackItem[]>([]);
  const [loadingInbox, setLoadingInbox] = useState(false);
  const onUnreadChangeRef = useRef(onUnreadChange);
  onUnreadChangeRef.current = onUnreadChange;

  const loadInbox = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingInbox(true);
    try {
      const res = await fetchAdminFeedback();
      setAdminItems(res.items);
      onUnreadChangeRef.current?.(res.unreadCount);
    } catch {
      // keep silent in side drawer
    } finally {
      setLoadingInbox(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin) {
      void loadInbox();
    }
  }, [isAdmin, loadInbox]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (message.trim().length < 3) {
      setError('Escreva pelo menos 3 caracteres.');
      return;
    }
    setSending(true);
    setError(null);
    setSentOk(false);
    try {
      await submitSiteFeedback({
        authorName: authorName.trim(),
        category,
        message: message.trim(),
      });
      setMessage('');
      setSentOk(true);
      window.setTimeout(() => setSentOk(false), 3500);
      if (isAdmin) void loadInbox();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar feedback.');
    } finally {
      setSending(false);
    }
  };

  const handleMarkRead = async (item: SiteFeedbackItem) => {
    const nextRead = !item.isRead;
    setAdminItems((prev) => {
      const next = prev.map((x) => (x.id === item.id ? { ...x, isRead: nextRead } : x));
      onUnreadChangeRef.current?.(next.filter((x) => !x.isRead).length);
      return next;
    });
    await markAdminFeedbackRead(item.id, nextRead).catch(() => void loadInbox());
  };

  const handleDelete = async (id: string) => {
    setAdminItems((prev) => {
      const remaining = prev.filter((x) => x.id !== id);
      onUnreadChangeRef.current?.(remaining.filter((x) => !x.isRead).length);
      return remaining;
    });
    await deleteAdminFeedback(id).catch(() => void loadInbox());
  };

  return (
    <div
      className={
        embedded ? 'p-4 sm:p-5 space-y-5' : 'flex-1 overflow-y-auto overscroll-contain p-4 space-y-4'
      }
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
        <div className="space-y-0.5">
          <p className="text-xs font-bold text-white flex items-center gap-1.5">
            <MessageSquarePlus className="w-3.5 h-3.5 text-amber-400" />
            <span>Envie uma ideia ou avise um bug</span>
          </p>
          <p className="text-[11px] text-zinc-400 leading-relaxed">
            Só o organizador do CAMP JP lê esta caixa de feedback.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`min-h-[34px] px-3 rounded-full text-[11px] font-semibold border transition-colors ${
                category === c.id
                  ? 'bg-amber-400 border-amber-300 text-zinc-950'
                  : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:border-zinc-600'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <input
          type="text"
          maxLength={60}
          value={authorName}
          onChange={(e) => setAuthorName(e.target.value)}
          placeholder="Seu nome ou @canal (opcional)"
          className="w-full min-h-[40px] px-3 rounded-lg bg-[#16161d] border border-zinc-800 text-base sm:text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-400"
        />

        <textarea
          rows={3}
          maxLength={800}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Conte o que achou, o que podemos melhorar ou se achou algum problema..."
          className="w-full px-3 py-2.5 rounded-lg bg-[#16161d] border border-zinc-800 text-base sm:text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-400 resize-none"
        />

        {error && <p className="text-[11px] text-red-300">{error}</p>}
        {sentOk && (
          <p className="text-[11px] text-emerald-300 inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Feedback enviado direto para o organizador!</span>
          </p>
        )}

        <motion.button
          type="submit"
          whileTap={{ scale: 0.97 }}
          disabled={sending || message.trim().length < 3}
          className="w-full min-h-[42px] rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-zinc-950 font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
        >
          <Send className="w-3.5 h-3.5" />
          <span>{sending ? 'Enviando...' : 'Enviar feedback'}</span>
        </motion.button>
      </form>

      {/* Admin-only Inbox */}
      {isAdmin && (
        <div className="border-t border-zinc-800/80 pt-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-amber-300 inline-flex items-center gap-1.5">
              <Inbox className="w-3.5 h-3.5" />
              <span>Caixa do Organizador ({adminItems.length})</span>
            </span>
            <button
              type="button"
              onClick={() => void loadInbox()}
              className="text-[11px] text-zinc-400 hover:text-white underline"
            >
              {loadingInbox ? 'Atualizando...' : 'Atualizar'}
            </button>
          </div>

          {adminItems.length === 0 ? (
            <p className="text-[11px] text-zinc-500">Nenhum feedback recebido ainda.</p>
          ) : (
            <div className="space-y-2">
              {adminItems.map((item) => (
                <article
                  key={item.id}
                  className={`rounded-xl border p-3 space-y-1.5 text-xs ${
                    item.isRead
                      ? 'border-zinc-800/80 bg-[#0d0d12] opacity-80'
                      : 'border-amber-400/45 bg-amber-400/[0.05]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-white truncate">
                      {item.authorName} ·{' '}
                      <span className="text-amber-300 uppercase font-mono-tabular text-[10px]">
                        {item.category}
                      </span>
                    </span>
                    <span className="font-mono-tabular text-[10px] text-zinc-500 shrink-0">
                      {formatFeedbackTime(item.createdAt)}
                    </span>
                  </div>
                  <p className="text-[12px] text-zinc-200 leading-relaxed whitespace-pre-line break-words">
                    {item.message}
                  </p>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleMarkRead(item)}
                      className="text-[11px] font-medium text-amber-300 hover:text-amber-200"
                    >
                      {item.isRead ? 'Marcar não lido' : 'Marcar como lido'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(item.id)}
                      aria-label="Apagar feedback"
                      className="text-zinc-500 hover:text-red-400 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
