"use client";

import { Fragment, type ReactNode, useState } from "react";

/**
 * Discord-flavoured markdown, rendered to React elements (never raw HTML):
 * **bold** *italic* __underline__ ~~strike~~ `code` ```block``` ||spoiler|| > quote, links, @mentions.
 */

function Spoiler({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <span className={`md-spoiler ${open ? "open" : ""}`} onClick={() => setOpen(true)}>
      {children}
    </span>
  );
}

const INLINE: { re: RegExp; render: (m: RegExpExecArray, key: number, ctx: Ctx) => ReactNode }[] = [
  { re: /`([^`\n]+)`/, render: (m, k) => <code key={k}>{m[1]}</code> },
  { re: /\|\|(.+?)\|\|/, render: (m, k, c) => <Spoiler key={k}>{inline(m[1], c)}</Spoiler> },
  { re: /\*\*(.+?)\*\*/, render: (m, k, c) => <strong key={k}>{inline(m[1], c)}</strong> },
  { re: /__(.+?)__/, render: (m, k, c) => <u key={k}>{inline(m[1], c)}</u> },
  { re: /~~(.+?)~~/, render: (m, k, c) => <s key={k}>{inline(m[1], c)}</s> },
  { re: /\*([^*\n]+)\*|_([^_\n]+)_/, render: (m, k, c) => <em key={k}>{inline(m[1] ?? m[2], c)}</em> },
  {
    re: /https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/,
    render: (m, k) => (
      <a key={k} href={m[0]} target="_blank" rel="noreferrer noopener">
        {m[0]}
      </a>
    ),
  },
  {
    re: /@([\p{L}\p{N}_.-]+(?: [\p{L}\p{N}_.-]+)?)/u,
    render: (m, k, c) => {
      const full = c.names.find((n) => m[0].slice(1).toLowerCase().startsWith(n.toLowerCase()));
      if (!full && m[1] !== "everyone" && m[1] !== "here") return m[0];
      const label = full ?? m[1];
      const rest = full ? m[0].slice(1 + full.length) : "";
      return (
        <Fragment key={k}>
          <span className="md-mention">@{label}</span>
          {rest}
        </Fragment>
      );
    },
  },
];

interface Ctx {
  names: string[];
}

function inline(text: string, ctx: Ctx): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  let key = 0;
  while (rest) {
    let best: { i: number; m: RegExpExecArray; r: (typeof INLINE)[number] } | null = null;
    for (const r of INLINE) {
      const m = r.re.exec(rest);
      if (m && (!best || m.index < best.i)) best = { i: m.index, m, r };
    }
    if (!best) {
      out.push(rest);
      break;
    }
    if (best.i > 0) out.push(rest.slice(0, best.i));
    out.push(best.r.render(best.m, key++, ctx));
    rest = rest.slice(best.i + best.m[0].length);
  }
  return out;
}

export default function Markdown({ text, names }: { text: string; names: string[] }) {
  const ctx = { names: [...names].sort((a, b) => b.length - a.length) };
  const blocks: ReactNode[] = [];
  const parts = text.split(/```(?:[\w-]*\n)?([\s\S]*?)```/);
  parts.forEach((part, i) => {
    if (i % 2 === 1) {
      blocks.push(<pre key={`c${i}`}>{part.replace(/\n$/, "")}</pre>);
      return;
    }
    const lines = part.split("\n");
    lines.forEach((line, j) => {
      const k = `${i}-${j}`;
      if (line.startsWith("> ")) blocks.push(<blockquote key={k}>{inline(line.slice(2), ctx)}</blockquote>);
      else if (/^#{1,3} /.test(line)) {
        const level = line.indexOf(" ");
        blocks.push(
          <div key={k} className={`md-h${level}`}>
            {inline(line.slice(level + 1), ctx)}
          </div>,
        );
      } else if (/^[-*] /.test(line)) blocks.push(<div key={k} className="md-li">• {inline(line.slice(2), ctx)}</div>);
      else {
        blocks.push(<Fragment key={k}>{inline(line, ctx)}</Fragment>);
        if (j < lines.length - 1) blocks.push(<br key={`${k}br`} />);
      }
    });
  });
  return <>{blocks}</>;
}

export function mentionsMe(text: string, myName: string) {
  const t = text.toLowerCase();
  return t.includes("@everyone") || t.includes("@here") || (myName && t.includes("@" + myName.toLowerCase()));
}
