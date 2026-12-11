import React from 'react';

function renderInline(text: string): React.ReactNode[] {
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith('`') && token.endsWith('`') && token.length >= 2) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded bg-[#0A0F1E] border border-slate-800 text-sky-300 font-mono text-xs"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    if (token.startsWith('**') && token.endsWith('**') && token.length >= 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-100">
          {token.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{token}</React.Fragment>;
  });
}

export function SimpleMarkdown({ content }: { content: string }) {
  const blocks = content.split(/```([\s\S]*?)```/g);

  return (
    <div className="space-y-3 text-sm text-slate-300 leading-relaxed">
      {blocks.map((block, blockIdx) => {
        if (blockIdx % 2 === 1) {
          const firstNewline = block.indexOf('\n');
          const lang = firstNewline !== -1 ? block.slice(0, firstNewline).trim() : '';
          const code = firstNewline !== -1 ? block.slice(firstNewline + 1) : block;
          return (
            <div key={blockIdx} className="rounded-lg bg-[#0A0F1E] border border-slate-800 overflow-hidden">
              {lang && (
                <div className="px-3 py-1.5 border-b border-slate-800 text-xs font-mono text-slate-400">
                  {lang}
                </div>
              )}
              <pre className="p-3.5 overflow-x-auto text-xs font-mono text-sky-200 leading-relaxed">
                <code>{code.trimEnd()}</code>
              </pre>
            </div>
          );
        }

        const lines = block.split('\n');
        const elements: React.ReactNode[] = [];
        let listBuffer: { ordered: boolean; items: string[] } | null = null;

        const flushList = (keyPrefix: string) => {
          if (!listBuffer) return;
          if (listBuffer.ordered) {
            elements.push(
              <ol key={`${keyPrefix}-ol`} className="list-decimal pl-5 space-y-1.5 text-slate-300">
                {listBuffer.items.map((item, i) => (
                  <li key={i}>{renderInline(item)}</li>
                ))}
              </ol>
            );
          } else {
            elements.push(
              <ul key={`${keyPrefix}-ul`} className="list-disc pl-5 space-y-1.5 text-slate-300">
                {listBuffer.items.map((item, i) => (
                  <li key={i}>{renderInline(item)}</li>
                ))}
              </ul>
            );
          }
          listBuffer = null;
        };

        lines.forEach((rawLine, lineIdx) => {
          const line = rawLine.trim();
          if (!line) {
            flushList(`${blockIdx}-${lineIdx}`);
            return;
          }

          if (line.startsWith('### ')) {
            flushList(`${blockIdx}-${lineIdx}`);
            elements.push(
              <h4 key={`${blockIdx}-${lineIdx}`} className="font-display text-sm font-semibold text-slate-100 pt-1">
                {renderInline(line.slice(4))}
              </h4>
            );
          } else if (line.startsWith('## ')) {
            flushList(`${blockIdx}-${lineIdx}`);
            elements.push(
              <h3 key={`${blockIdx}-${lineIdx}`} className="font-display text-base font-semibold text-slate-100 pt-1">
                {renderInline(line.slice(3))}
              </h3>
            );
          } else if (line.startsWith('# ')) {
            flushList(`${blockIdx}-${lineIdx}`);
            elements.push(
              <h2 key={`${blockIdx}-${lineIdx}`} className="font-display text-lg font-semibold text-slate-100 pt-1">
                {renderInline(line.slice(2))}
              </h2>
            );
          } else if (/^[-*]\s+/.test(line)) {
            if (listBuffer && listBuffer.ordered) flushList(`${blockIdx}-${lineIdx}`);
            if (!listBuffer) listBuffer = { ordered: false, items: [] };
            listBuffer.items.push(line.replace(/^[-*]\s+/, ''));
          } else if (/^\d+\.\s+/.test(line)) {
            if (listBuffer && !listBuffer.ordered) flushList(`${blockIdx}-${lineIdx}`);
            if (!listBuffer) listBuffer = { ordered: true, items: [] };
            listBuffer.items.push(line.replace(/^\d+\.\s+/, ''));
          } else {
            flushList(`${blockIdx}-${lineIdx}`);
            elements.push(
              <p key={`${blockIdx}-${lineIdx}`}>{renderInline(line)}</p>
            );
          }
        });

        flushList(`${blockIdx}-end`);
        return <React.Fragment key={blockIdx}>{elements}</React.Fragment>;
      })}
    </div>
  );
}
