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
        {/* Clean Editorial Header */}
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-zinc-800/80 pb-3">
          <div>
            <p className="text-xs font-mono-tabular text-amber-400">
              Apoio oficial · {partners.length} {partners.length === 1 ? 'canal' : 'canais'}
            </p>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white leading-tight">
              {organizerPartners.length > 0
                ? 'Organização & Parceiros'
                : 'Criadores Parceiros'}
            </h2>
          </div>
          <span className="text-xs text-zinc-400">Canais que fortalecem o CAMP JP</span>
        </div>

        {/* Organizer Feature Strip (no nested box-in-box) */}
        {organizerPartners.map((org) => {
          const safeUrl = isSafeHttpUrl(org.channelUrl) ? org.channelUrl : '';
          return (
            <motion.div
              key={org.id}
              whileHover={{ y: -2 }}
              transition={{ duration: 0.18 }}
              className="rounded-lg border border-amber-400/35 bg-gradient-to-r from-amber-400/[0.08] via-[#11100d] to-[#0b0b0f] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5"
            >
              <div className="flex items-center gap-4 min-w-0">
                <div className="ring-2 ring-amber-400/80 rounded-full shrink-0">
                  <ParticipantAvatar
                    name={org.name}
                    channelName={org.name}
                    avatarUrl={org.avatarUrl}
                    channelUrl={org.channelUrl}
                    sizeClass="w-14 h-14 sm:w-16 sm:h-16"
                  />
                </div>
                <div className="min-w-0 space-y-1">
                  <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
                    <Crown className="w-3.5 h-3.5 shrink-0" />
                    <span>{org.role || 'Organizador Oficial'}</span>
                  </p>
                  <h3 className="font-display text-lg sm:text-xl font-extrabold text-white truncate">
                    {org.name}
                  </h3>
                  <p className="text-xs text-zinc-300 leading-relaxed line-clamp-2 max-w-xl">
                    {org.highlightNote ||
                      'Criador e organizador oficial das edições do campeonato CAMP JP.'}
                  </p>
                </div>
              </div>

              {safeUrl && (
                <a
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full text-xs font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 transition-colors whitespace-nowrap shrink-0"
                >
                  <Youtube className="w-4 h-4" />
                  <span>Abrir Canal</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
              )}
            </motion.div>
          );
        })}

        {/* Clean Partner Creators Grid */}
        {regularPartners.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {regularPartners.map((partner) => {
              const safeUrl = isSafeHttpUrl(partner.channelUrl) ? partner.channelUrl : '';
              const inner = (
                <div className="flex items-start justify-between gap-3 w-full">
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
                      <p className="text-[11px] font-medium text-amber-400/90 truncate">
                        {partner.role || 'Canal Parceiro'}
                      </p>
                      {partner.highlightNote && (
                        <p className="text-[11px] text-zinc-400 line-clamp-1">
                          {partner.highlightNote}
                        </p>
                      )}
                    </div>
                  </div>
                  {safeUrl && (
                    <span className="w-8 h-8 rounded-full border border-zinc-800 bg-[#0d0d12] group-hover:border-amber-400/60 group-hover:text-amber-300 text-zinc-400 inline-flex items-center justify-center shrink-0 transition-colors">
                      <ArrowUpRight className="w-4 h-4" />
                    </span>
                  )}
                </div>
              );

              return safeUrl ? (
                <motion.a
                  key={partner.id}
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  whileHover={{ y: -2 }}
                  transition={{ duration: 0.16 }}
                  className="group rounded-lg border border-zinc-800/80 bg-[#0c0c10] hover:border-amber-400/45 hover:bg-[#111116] p-4 flex items-center transition-colors"
                >
                  {inner}
                </motion.a>
              ) : (
                <div
                  key={partner.id}
                  className="rounded-lg border border-zinc-800/80 bg-[#0c0c10] p-4 flex items-center"
                >
                  {inner}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
