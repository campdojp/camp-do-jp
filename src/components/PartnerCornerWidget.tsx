import { Crown, ExternalLink, Youtube } from 'lucide-react';
import { isSafeHttpUrl } from '../config/constants';
import type { PartnerYouTuber } from '../types/championship';
import { ParticipantAvatar } from './ParticipantAvatar';

interface PartnerCornerWidgetProps {
  partners: PartnerYouTuber[] | undefined;
  visible: boolean;
}

export function PartnerCornerWidget({ partners, visible }: PartnerCornerWidgetProps) {
  if (!visible || !partners || partners.length === 0) return null;

  const organizerPartners = partners.filter((p) => Boolean(p.isOrganizer));
  const regularPartners = partners.filter((p) => !p.isOrganizer);

  return (
    <section
      aria-label="Organização e Parceiros do CAMP JP"
      className="max-w-6xl mx-auto w-full px-4 sm:px-6 pt-12"
    >
      <div className="studio-panel rounded-sm p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-zinc-800/80 pb-3.5">
          <div className="flex items-center gap-2.5">
            <Youtube className="w-4 h-4 text-red-400 shrink-0" />
            <div>
              <h2 className="font-display text-sm font-bold text-white">
                {organizerPartners.length > 0
                  ? `Organização & Criadores Parceiros (${partners.length})`
                  : `Criadores Parceiros (${partners.length})`}
              </h2>
              <p className="text-[11px] text-zinc-400">
                Canais oficiais e criadores que apoiam e divulgam esta edição do CAMP JP
              </p>
            </div>
          </div>
          <span className="font-mono-tabular text-[11px] uppercase tracking-wider text-amber-400 shrink-0">
            Apoio Oficial
          </span>
        </div>

        {organizerPartners.length > 0 && (
          <div className="grid grid-cols-1 gap-3">
            {organizerPartners.map((org) => {
              const safeUrl = isSafeHttpUrl(org.channelUrl) ? org.channelUrl : '';
              return (
                <div
                  key={org.id}
                  className="studio-panel-accent rounded-sm p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="ring-2 ring-amber-400/75 rounded-full shrink-0">
                      <ParticipantAvatar
                        name={org.name}
                        channelName={org.name}
                        avatarUrl={org.avatarUrl}
                        channelUrl={org.channelUrl}
                        sizeClass="w-12 h-12 sm:w-14 sm:h-14"
                      />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <p className="inline-flex items-center gap-1.5 text-[10px] font-mono-tabular uppercase tracking-wider text-amber-300 font-semibold">
                        <Crown className="w-3 h-3 shrink-0" />
                        <span>{org.role || 'Organizador Oficial'}</span>
                      </p>
                      <p className="font-display text-base sm:text-lg font-bold text-white truncate">
                        {org.name}
                      </p>
                      <p className="text-xs text-zinc-300 line-clamp-2">
                        {org.highlightNote ||
                          'Idealizador e organizador oficial do campeonato de edição CAMP JP.'}
                      </p>
                    </div>
                  </div>
                  {safeUrl && (
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm shrink-0 transition-colors whitespace-nowrap"
                    >
                      <Youtube className="w-3.5 h-3.5" />
                      <span>Visitar Canal Oficial</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {regularPartners.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {regularPartners.map((partner) => {
              const safeUrl = isSafeHttpUrl(partner.channelUrl) ? partner.channelUrl : '';
              const cardBody = (
                <>
                  <div className="flex items-center gap-3 min-w-0">
                    <ParticipantAvatar
                      name={partner.name}
                      channelName={partner.name}
                      avatarUrl={partner.avatarUrl}
                      channelUrl={partner.channelUrl}
                      sizeClass="w-10 h-10"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-zinc-100 truncate">{partner.name}</p>
                      <p className="text-[11px] font-mono-tabular text-zinc-400 truncate">
                        {partner.role || 'Parceiro Oficial'}
                      </p>
                    </div>
                  </div>
                  {safeUrl && <ExternalLink className="w-3.5 h-3.5 text-zinc-400 shrink-0" />}
                </>
              );

              return safeUrl ? (
                <a
                  key={partner.id}
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 min-h-[48px] rounded-sm border border-zinc-800/80 bg-[#08080a] hover:border-amber-400/50 hover:bg-[#121216] transition-colors"
                >
                  {cardBody}
                </a>
              ) : (
                <div
                  key={partner.id}
                  className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 min-h-[48px] rounded-sm border border-zinc-800/80 bg-[#08080a]"
                >
                  {cardBody}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
