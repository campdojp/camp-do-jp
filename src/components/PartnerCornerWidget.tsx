import { ChevronDown, ChevronUp, ExternalLink, Youtube } from 'lucide-react';
import { useState } from 'react';
import { isSafeHttpUrl } from '../config/constants';
import type { PartnerYouTuber } from '../types/championship';
import { ParticipantAvatar } from './ParticipantAvatar';

interface PartnerCornerWidgetProps {
  partners: PartnerYouTuber[] | undefined;
  visible: boolean;
}

export function PartnerCornerWidget({ partners, visible }: PartnerCornerWidgetProps) {
  const [collapsed, setCollapsed] = useState(false);

  if (!visible || !partners || partners.length === 0) return null;

  return (
    <aside
      aria-label="Parceiros que divulgam o projeto"
      className="hidden xl:block fixed bottom-5 right-5 z-30 w-72 border border-zinc-800/95 bg-[#0b0b0e]/95 backdrop-blur-md rounded-sm shadow-2xl"
    >
      <button
        type="button"
        onClick={() => setCollapsed((prev) => !prev)}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 border-b border-zinc-800/80 text-left hover:bg-[#121216] transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Youtube className="w-3.5 h-3.5 text-red-400 shrink-0" />
          <span className="text-[11px] font-mono-tabular uppercase tracking-wider text-amber-400 truncate">
            Parceiros ({partners.length})
          </span>
        </div>
        {collapsed ? (
          <ChevronUp className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
        ) : (
          <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
        )}
      </button>

      {!collapsed && (
        <div className="p-2.5 space-y-1.5 max-h-72 overflow-y-auto">
          <p className="px-1 text-[11px] text-zinc-400">
            Criadores que ajudaram a divulgar o CAMP JP
          </p>
          {partners.map((partner) => {
            const safeUrl = isSafeHttpUrl(partner.channelUrl) ? partner.channelUrl : '';
            const content = (
              <>
                <div className="flex items-center gap-2.5 min-w-0">
                  <ParticipantAvatar
                    name={partner.name}
                    channelName={partner.name}
                    avatarUrl={partner.avatarUrl}
                    sizeClass="w-7 h-7"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-zinc-100 truncate">{partner.name}</p>
                    <p className="text-[10px] font-mono-tabular text-zinc-500 truncate">
                      {partner.role || 'Parceiro Oficial'}
                    </p>
                  </div>
                </div>
                {safeUrl && <ExternalLink className="w-3 h-3 text-zinc-500 shrink-0" />}
              </>
            );

            return safeUrl ? (
              <a
                key={partner.id}
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-sm border border-zinc-800/70 bg-[#121216]/70 hover:border-amber-400/50 hover:bg-[#121216] transition-colors"
              >
                {content}
              </a>
            ) : (
              <div
                key={partner.id}
                className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-sm border border-zinc-800/70 bg-[#121216]/70"
              >
                {content}
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
}
