import { Check, Copy } from 'lucide-react';
import { memo, useState } from 'react';

/**
 * Lightweight, zero-dependency, XSS-safe Markdown renderer built specifically
 * for Kroma 2.0 responses on desktop and mobile.
 *
 * Supports:
 * - Fenced code blocks (```lang) with custom token highlighting + Copy button + horizontal scroll
 * - GFM tables (| col | col |) wrapped in responsive horizontal scroll containers
 * - Headings (#, ##, ###), bullet & numbered lists, blockquotes (>), horizontal rules (---)
 * - Inline **bold**, *italic*, ~~strike~~, `code`, and safe http/https links
 */

const SAFE_URL_RE = /^(https?:\/\/|\/)/i;

const TOKEN_RE =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|--[^\n]*|#[^\n]*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\b(const|let|var|function|return|if|else|for|while|switch|case|break|continue|import|from|export|default|async|await|try|catch|finally|throw|new|class|extends|interface|type|enum|true|false|null|undefined|SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|ALTER|JOIN|LEFT|RIGHT|INNER|ORDER|BY|GROUP|LIMIT|AS|AND|OR|NOT|def|elif|pass|with|None|True|False)\b|\b(\d+(?:\.\d+)?)\b/g;

function highlightCodeLine(line: string, lang: string): React.ReactNode[] {
  const lower = lang.toLowerCase();
  const useHashComment = ['python', 'py', 'bash', 'sh', 'zsh', 'yaml', 'yml', 'toml'].includes(lower);
  const useSqlComment = ['sql', 'postgres', 'postgresql'].includes(lower);

  const tokens: React.ReactNode[] = [];
  let lastIndex = 0;
  TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = TOKEN_RE.exec(line)) !== null) {
    const [full, comment, str, kw, num] = match;
    if (comment) {
      if (comment.startsWith('#') && !useHashComment) {
        continue;
      }
      if (comment.startsWith('--') && !useSqlComment) {
        continue;
      }
    }
    if (match.index > lastIndex) {
      tokens.push(<span key={`t-${lastIndex}`}>{line.slice(lastIndex, match.index)}</span>);
    }
    if (comment) {
      tokens.push(
        <span key={`c-${match.index}`} className="text-zinc-500 italic">
          {full}
        </span>,
      );
    } else if (str) {
      tokens.push(
        <span key={`s-${match.index}`} className="text-emerald-300">
          {full}
        </span>,
      );
    } else if (kw) {
      tokens.push(
        <span key={`k-${match.index}`} className="text-amber-300 font-medium">
          {full}
        </span>,
      );
    } else if (num) {
      tokens.push(
        <span key={`n-${match.index}`} className="text-sky-300">
          {full}
        </span>,
      );
    }
    lastIndex = match.index + full.length;
  }

  if (lastIndex < line.length) {
    tokens.push(<span key={`end-${lastIndex}`}>{line.slice(lastIndex)}</span>);
  }
  return tokens.length > 0 ? tokens : [<span key="empty">{line}</span>];
}

function CodeBlock({ code, language }: { code: string; language: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be blocked in restricted iframes
    }
  };

  const label = (language || 'código').toLowerCase();
  const lines = code.split('\n');

  return (
    <div className="my-3 rounded-xl border border-white/[0.09] bg-[#0d0f14] overflow-hidden max-w-full">
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-white/[0.07] bg-[#12151c]">
        <span className="text-[11px] font-mono-tabular text-zinc-400 tracking-tight lowercase">
          {label}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="min-h-[30px] px-2.5 rounded-lg text-[11px] font-medium text-zinc-300 hover:text-white hover:bg-white/[0.08] inline-flex items-center gap-1.5 transition-colors"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-emerald-300">Copiado</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copiar</span>
            </>
          )}
        </button>
      </div>
      <div className="overflow-x-auto overscroll-x-contain">
        <pre className="p-3.5 text-[12.5px] leading-[1.6] font-mono-tabular text-zinc-200 whitespace-pre">
          <code>
            {lines.map((ln, idx) => (
              <div key={idx} className="min-h-[1.35em]">
                {highlightCodeLine(ln, label)}
              </div>
            ))}
          </code>
        </pre>
      </div>
    </div>
  );
}

const INLINE_TOKEN_RE =
  /(`[^`\n]+`|\[[^\]]+\]\([^)\s]+\)|\*\*\*[^*\n]+?\*\*\*|\*\*(?:(?!\*\*).|\n)+?\*\*|~~(?:(?!~~).)+?~~|\*(?!\s)(?:[^*\n]|\\\*)*?(?<!\s)\*)/;

function renderInline(text: string, depth = 0, keyPrefix = 'in'): React.ReactNode[] {
  if (!text) return [];
  if (depth > 4) return [<span key={`${keyPrefix}-max`}>{text}</span>];

  const out: React.ReactNode[] = [];
  let remaining = text;
  let seg = 0;

  while (remaining.length > 0) {
    const match = INLINE_TOKEN_RE.exec(remaining);
    if (!match || match.index === undefined) {
      out.push(<span key={`${keyPrefix}-t-${seg++}`}>{remaining}</span>);
      break;
    }

    if (match.index > 0) {
      out.push(<span key={`${keyPrefix}-t-${seg++}`}>{remaining.slice(0, match.index)}</span>);
    }

    const token = match[0];
    const k = `${keyPrefix}-${seg++}`;

    if (token.startsWith('`') && token.endsWith('`') && token.length >= 2) {
      out.push(
        <code
          key={k}
          className="px-1.5 py-0.5 rounded-md bg-white/[0.08] border border-white/[0.08] font-mono-tabular text-[0.87em] text-amber-200 break-words"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('***') && token.endsWith('***') && token.length >= 6) {
      out.push(
        <strong key={k} className="font-semibold italic text-white">
          {renderInline(token.slice(3, -3), depth + 1, k)}
        </strong>,
      );
    } else if (token.startsWith('**') && token.endsWith('**') && token.length >= 4) {
      out.push(
        <strong key={k} className="font-semibold text-white">
          {renderInline(token.slice(2, -2), depth + 1, k)}
        </strong>,
      );
    } else if (token.startsWith('~~') && token.endsWith('~~') && token.length >= 4) {
      out.push(
        <del key={k} className="line-through text-zinc-400">
          {renderInline(token.slice(2, -2), depth + 1, k)}
        </del>,
      );
    } else if (token.startsWith('*') && token.endsWith('*') && token.length >= 2) {
      out.push(
        <em key={k} className="italic text-zinc-200">
          {renderInline(token.slice(1, -1), depth + 1, k)}
        </em>,
      );
    } else if (token.startsWith('[')) {
      const m = token.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
      if (m && SAFE_URL_RE.test(m[2])) {
        const isExternal = /^https?:\/\//i.test(m[2]);
        out.push(
          <a
            key={k}
            href={m[2]}
            target={isExternal ? '_blank' : undefined}
            rel={isExternal ? 'noopener noreferrer' : undefined}
            className="text-amber-300 underline underline-offset-2 hover:text-amber-200 break-words"
          >
            {renderInline(m[1], depth + 1, k)}
          </a>,
        );
      } else {
        out.push(<span key={k}>{token}</span>);
      }
    } else {
      out.push(<span key={k}>{token}</span>);
    }

    remaining = remaining.slice(match.index + token.length);
  }

  return out;
}

function splitTableRow(row: string): string[] {
  return row
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const cleaned = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  if (!cleaned.includes('-')) return false;
  return cleaned
    .split('|')
    .every((cell) => /^\s*:?-{2,}:?\s*$/.test(cell));
}

const STREAM_CURSOR = (
  <span
    aria-hidden="true"
    className="inline-block w-[6px] h-[15px] ml-1 align-[-2px] bg-amber-400/90 rounded-[2px] animate-pulse"
  />
);

export const KromaMarkdown = memo(function KromaMarkdown({
  text,
  showCursor = false,
}: {
  text: string;
  showCursor?: boolean;
}) {
  const rawLines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: Array<{ kind: 'code' | 'hr' | 'h' | 'table' | 'quote' | 'list' | 'p'; node: React.ReactNode }> = [];

  let i = 0;
  while (i < rawLines.length) {
    const rawLine = rawLines[i];
    const trimmed = rawLine.trim();

    // 1. Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < rawLines.length && !rawLines[i].trim().startsWith('```')) {
        codeLines.push(rawLines[i]);
        i++;
      }
      if (i < rawLines.length) i++; // consume closing fence
      blocks.push({
        kind: 'code',
        node: <CodeBlock key={`code-${i}`} code={codeLines.join('\n')} language={lang} />,
      });
      continue;
    }

    // 2. Empty line
    if (!trimmed) {
      i++;
      continue;
    }

    // 3. Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({
        kind: 'hr',
        node: <hr key={`hr-${i}`} className="border-white/[0.08] my-4" />,
      });
      i++;
      continue;
    }

    // 4. Headings (# .. ######)
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = headingMatch[2];
      const cls =
        level === 1
          ? 'font-display text-lg font-bold text-white pt-3 first:pt-0 tracking-tight'
          : level === 2
            ? 'font-display text-[16px] font-bold text-white pt-3 first:pt-0 tracking-tight'
            : level === 3
              ? 'font-display text-[15px] font-semibold text-white pt-2.5 first:pt-0'
              : 'font-display text-[14px] font-semibold text-zinc-100 pt-2 first:pt-0';
      blocks.push({
        kind: 'h',
        node: (
          <h4 key={`h-${i}`} className={cls}>
            {renderInline(content)}
          </h4>
        ),
      });
      i++;
      continue;
    }

    // 5. GFM Table
    if (
      trimmed.includes('|') &&
      i + 1 < rawLines.length &&
      isTableSeparator(rawLines[i + 1])
    ) {
      const headers = splitTableRow(rawLine);
      i += 2;
      const rows: string[][] = [];
      while (i < rawLines.length && rawLines[i].trim().includes('|') && rawLines[i].trim() !== '') {
        rows.push(splitTableRow(rawLines[i]));
        i++;
      }
      blocks.push({
        kind: 'table',
        node: (
          <div
            key={`tbl-${i}`}
            className="my-3 rounded-xl border border-white/[0.09] overflow-x-auto overscroll-x-contain bg-[#0c0e13]"
          >
            <table className="w-full text-left border-collapse text-[13px] min-w-[320px]">
              <thead className="border-b border-white/[0.09] bg-white/[0.03]">
                <tr>
                  {headers.map((h, hi) => (
                    <th
                      key={hi}
                      className="px-3.5 py-2.5 font-semibold text-zinc-200 whitespace-nowrap"
                    >
                      {renderInline(h)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {rows.map((row, ri) => (
                  <tr key={ri} className="hover:bg-white/[0.02]">
                    {headers.map((_, ci) => (
                      <td
                        key={ci}
                        className="px-3.5 py-2.5 text-zinc-300 tabular-nums align-top"
                      >
                        {renderInline(row[ci] ?? '')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ),
      });
      continue;
    }

    // 6. Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < rawLines.length && rawLines[i].trim().startsWith('>')) {
        quoteLines.push(rawLines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({
        kind: 'quote',
        node: (
          <blockquote
            key={`bq-${i}`}
            className="my-2.5 rounded-xl border border-white/[0.08] bg-white/[0.025] px-4 py-3 text-[14px] leading-[1.65] text-zinc-300"
          >
            {quoteLines.map((ql, qi) => (
              <p key={qi} className={qi > 0 ? 'mt-1.5' : ''}>
                {ql ? renderInline(ql) : '\u00A0'}
              </p>
            ))}
          </blockquote>
        ),
      });
      continue;
    }

    // 7. Bullet or numbered list
    const bulletStart = trimmed.match(/^[•\-*]\s+(.*)$/);
    const numStart = trimmed.match(/^(\d+\.)\s+(.*)$/);
    if (bulletStart || numStart) {
      const items: Array<{ marker: string; content: string; isLast?: boolean }> = [];
      while (i < rawLines.length) {
        const cur = rawLines[i].trim();
        const bm = cur.match(/^[•\-*]\s+(.*)$/);
        const nm = cur.match(/^(\d+\.)\s+(.*)$/);
        if (bm) {
          items.push({ marker: '', content: bm[1] });
          i++;
        } else if (nm) {
          items.push({ marker: nm[1], content: nm[2] });
          i++;
        } else {
          break;
        }
      }
      const isTail = i >= rawLines.length || rawLines.slice(i).every((l) => !l.trim());
      blocks.push({
        kind: 'list',
        node: (
          <ul key={`ul-${i}`} className="space-y-2 pl-0.5 my-1">
            {items.map((item, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2.5 text-[15px] leading-[1.68] text-zinc-200"
              >
                {item.marker ? (
                  <span className="font-mono-tabular text-[13px] font-semibold text-amber-400 mt-[3px] shrink-0 min-w-[1.25rem]">
                    {item.marker}
                  </span>
                ) : (
                  <span
                    aria-hidden="true"
                    className="mt-[11px] w-1.5 h-1.5 rounded-full bg-zinc-400/80 shrink-0"
                  />
                )}
                <span className="min-w-0 flex-1 break-words">
                  {renderInline(item.content)}
                  {showCursor && isTail && idx === items.length - 1 ? STREAM_CURSOR : null}
                </span>
              </li>
            ))}
          </ul>
        ),
      });
      continue;
    }

    // 8. Paragraph
    const paraLines: string[] = [];
    while (i < rawLines.length) {
      const cur = rawLines[i].trim();
      if (
        !cur ||
        cur.startsWith('```') ||
        /^#{1,6}\s+/.test(cur) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(cur) ||
        cur.startsWith('>') ||
        /^[•\-*]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur) ||
        (cur.includes('|') && i + 1 < rawLines.length && isTableSeparator(rawLines[i + 1]))
      ) {
        break;
      }
      paraLines.push(cur);
      i++;
    }
    const isTailPara = i >= rawLines.length || rawLines.slice(i).every((l) => !l.trim());
    blocks.push({
      kind: 'p',
      node: (
        <p key={`p-${i}`} className="text-[15px] leading-[1.72] text-zinc-200 break-words">
          {paraLines.map((pl, pi) => (
            <span key={pi}>
              {pi > 0 && <br />}
              {renderInline(pl)}
            </span>
          ))}
          {showCursor && isTailPara ? STREAM_CURSOR : null}
        </p>
      ),
    });
  }

  const lastKind = blocks[blocks.length - 1]?.kind;
  const needsFallbackCursor = showCursor && lastKind !== 'p' && lastKind !== 'list';

  return (
    <div className="space-y-3 min-w-0 max-w-full">
      {blocks.map((b) => b.node)}
      {needsFallbackCursor && <div className="h-4">{STREAM_CURSOR}</div>}
    </div>
  );
});
