import { ArrowUpRight, Crown, Youtube } from 'lucide-react';
import { motion } from 'motion/react';
import { isSafeHttpUrl } from '../config/constants';
import type { PartnerYouTuber } from '../types/championship';
import { ParticipantAvatar } from './ParticipantAvatar';

interface PartnerCornerWidgetProps {
  partners: PartnerYouTuber[] | undefined;
  visible: boolean;
  embedded?: boolean;
}

export function PartnerCornerWidget({
  partners,
  visible,
  embedded = false,
}: PartnerCornerWidgetProps) {
  if (!visible || !partners || partners.length === 0) return null;

  const organizerPartners = partners.filter((p) => Boolean(p.isOrganizer));
  const regularPartners = partners.filter((p) => !p.isOrganizer);

  return (
    <section
      aria-label="Organização e Criadores Parceiros do CAMP JP"
      className={`max-w-6xl mx-auto w-full px-4 sm:px-6 ${embedded ? '' : 'pt-12'}`}
    >
      <div className="space-y-6">
        {/* Clean Header */}
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-zinc-800/80 pb-3.5">
          <div className="space-y-0.5">
            <p className="text-xs font-mono-tabular text-amber-400">
              {partners.length} {partners.length === 1 ? 'canal oficial' : 'canais oficiais'}
            </p>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white leading-tight">
              {organizerPartners.length > 0
                ? 'Organização e Parceiros'
                : 'Criadores Parceiros'}
            </h2>
          </div>
          <p className="text-xs text-zinc-400">Quem faz o CAMP JP acontecer</p>
        </div>

        {/* Organizer Feature Banner — calm, flat, editorial */}
        {organizerPartners.map((org) => {
          const safeUrl = isSafeHttpUrl(org.channelUrl) ? org.channelUrl : '';
          return (
            <div
              key={org.id}
              className="rounded-xl border border-amber-400/35 bg-gradient-to-br from-amber-400/[0.08] via-[#100f0c] to-[#0a0a0d] p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-5"
            >
              <div className="flex items-center gap-4 min-w-0">
                <div className="ring-2 ring-amber-400/80 rounded-full shrink-0">
                  <ParticipantAvatar
                    name={org.name}
                    channelName={org.name}
                    avatarUrl={org.avatarUrl}
                    channelUrl={org.channelUrl}
                    sizeClass="w-16 h-16 sm:w-18 sm:h-18"
                  />
                </div>
                <div className="min-w-0 space-y-1">
                  <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                    <Crown className="w-3.5 h-3.5 shrink-0" />
                    <span>{org.role || 'Organizador Oficial'}</span>
                  </p>
                  <h3 className="font-display text-xl sm:text-2xl font-extrabold text-white truncate">
                    {org.name}
                  </h3>
                  <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed line-clamp-2 max-w-xl">
                    {org.highlightNote ||
                      'Criador e organizador oficial do CAMP JP no YouTube.'}
                  </p>
                </div>
              </div>

              {safeUrl && (
                <a
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[46px] inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg text-xs sm:text-sm font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 transition-colors whitespace-nowrap shrink-0"
                >
                  <Youtube className="w-4 h-4" />
                  <span>Ir para o canal</span>
                  <ArrowUpRight className="w-4 h-4" />
                </a>
              )}
            </div>
          );
        })}

        {/* Regular Partner Roster — clean hairline-separated editorial grid */}
        {regularPartners.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-1 border-t border-zinc-800/70 pt-2">
            {regularPartners.map((partner) => {
              const safeUrl = isSafeHttpUrl(partner.channelUrl) ? partner.channelUrl : '';
              const content = (
                <div className="flex items-center justify-between gap-3 w-full">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <ParticipantAvatar
                      name={partner.name}
                      channelName={partner.name}
                      avatarUrl={partner.avatarUrl}
                      channelUrl={partner.channelUrl}
                      sizeClass="w-12 h-12"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <h3 className="font-display text-sm font-bold text-white truncate group-hover:text-amber-300 transition-colors">
                        {partner.name}
                      </h3>
                      <p className="text-xs text-zinc-400 truncate">
                        {partner.role || 'Canal Parceiro'}
                      </p>
                      {partner.highlightNote && (
                        <p className="text-[11px] text-zinc-500 line-clamp-1">
                          {partner.highlightNote}
                        </p>
                      )}
                    </div>
                  </div>
                  {safeUrl && (
                    <ArrowUpRight className="w-4 h-4 text-zinc-500 group-hover:text-amber-400 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 shrink-0 transition-all" />
                  )}
                </div>
              );

              return safeUrl ? (
                <motion.a
                  key={partner.id}
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  whileHover={{ x: 2 }}
                  transition={{ duration: 0.14 }}
                  className="group py-4 border-b border-zinc-800/70 flex items-center transition-colors hover:border-amber-400/45"
                >
                  {content}
                </motion.a>
              ) : (
                <div
                  key={partner.id}
                  className="py-4 border-b border-zinc-800/70 flex items-center"
                >
                  {content}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
