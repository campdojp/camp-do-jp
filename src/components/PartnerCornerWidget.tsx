import { ExternalLink, Youtube } from 'lucide-react';
import { isSafeHttpUrl } from '../config/constants';
import type { PartnerYouTuber } from '../types/championship';
import { ParticipantAvatar } from './ParticipantAvatar';

interface PartnerCornerWidgetProps {
  partners: PartnerYouTuber[] | undefined;
  visible: boolean;
}

export function PartnerCornerWidget({ partners, visible }: PartnerCornerWidgetProps) {
  if (!visible || !partners || partners.length === 0) return null;

  return (
    <section
      aria-label="Parceiros que divulgaram o CAMP JP"
      className="max-w-6xl mx-auto w-full px-4 sm:px-6 pt-12"
    >
      <div className="border border-zinc-800/90 bg-[#0b0b0e] rounded-sm p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-zinc-800/80 pb-3.5">
          <div className="flex items-center gap-2.5">
            <Youtube className="w-4 h-4 text-red-400 shrink-0" />
            <div>
              <h2 className="font-display text-sm font-semibold text-white">
                Criadores Parceiros ({partners.length})
              </h2>
              <p className="text-[11px] text-zinc-400">
                YouTubers que fortaleceram e divulgaram esta edição do CAMP JP
              </p>
            </div>
          </div>
          <span className="font-mono-tabular text-[11px] uppercase tracking-wider text-amber-400 shrink-0">
            Apoio Oficial
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {partners.map((partner) => {
            const safeUrl = isSafeHttpUrl(partner.channelUrl) ? partner.channelUrl : '';
            const cardBody = (
              <>
                <div className="flex items-center gap-3 min-w-0">
                  <ParticipantAvatar
                    name={partner.name}
                    channelName={partner.name}
                    avatarUrl={partner.avatarUrl}
                    channelUrl={partner.channelUrl}
                    sizeClass="w-9 h-9"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-zinc-100 truncate">{partner.name}</p>
                    <p className="text-[10px] font-mono-tabular text-zinc-500 truncate">
                      {partner.role || 'Parceiro Oficial'}
                    </p>
                  </div>
                </div>
                {safeUrl && <ExternalLink className="w-3.5 h-3.5 text-zinc-500 shrink-0" />}
              </>
            );

            return safeUrl ? (
              <a
                key={partner.id}
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-sm border border-zinc-800/80 bg-[#08080a] hover:border-amber-400/50 hover:bg-[#121216] transition-colors"
              >
                {cardBody}
              </a>
            ) : (
              <div
                key={partner.id}
                className="flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-sm border border-zinc-800/80 bg-[#08080a]"
              >
                {cardBody}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
