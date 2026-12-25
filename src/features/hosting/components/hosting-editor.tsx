import { useMemo, useRef } from "react";

/**
 * Lightweight code editor: a transparent textarea over a highlighted
 * <pre>, with a line-number gutter. No editor library — the panel
 * must stay light on Via / old WebView, where this degrades to a
 * plain monospace textarea with line numbers. Highlighting is a
 * small tokenizer (comments, strings, tags, keywords, numbers),
 * rendered as React text nodes, never innerHTML.
 */

const KEYWORDS =
  /\b(?:function|return|if|else|elseif|foreach|for|while|echo|new|class|const|let|var|import|from|export|default|async|await|try|catch|throw|switch|case|break|continue|typeof|instanceof|in|of|do|void|delete|yield|static|public|private|protected|extends|implements|namespace|use|require|include|true|false|null|undefined|this|self|fn|def|print)\b/;

interface Token {
  text: string;
  kind: "comment" | "string" | "tag" | "keyword" | "number" | "plain";
}

const TOKEN_RE =
  /(\/\*[\s\S]*?\*\/|\/\/[^\n]*|#[^\n]*|<!--[\s\S]*?-->)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|(<\/?[a-zA-Z][^>\s]*|\/?>)|(\b\d+(?:\.\d+)?\b)/g;

function tokenize(code: string): Token[] {
  const tokens: Token[] = [];
  let last = 0;
  for (const match of code.matchAll(TOKEN_RE)) {
    const index = match.index ?? 0;
    if (index > last) pushPlain(tokens, code.slice(last, index));
    const kind = match[1]
      ? "comment"
      : match[2]
        ? "string"
        : match[3]
          ? "tag"
          : "number";
    tokens.push({ text: match[0], kind });
    last = index + match[0].length;
  }
  if (last < code.length) pushPlain(tokens, code.slice(last));
  return tokens;
}

function pushPlain(tokens: Token[], text: string) {
  let rest = text;
  while (rest) {
    const match = KEYWORDS.exec(rest);
    if (!match) {
      tokens.push({ text: rest, kind: "plain" });
      return;
    }
    if (match.index > 0) {
      tokens.push({ text: rest.slice(0, match.index), kind: "plain" });
    }
    tokens.push({ text: match[0], kind: "keyword" });
    rest = rest.slice(match.index + match[0].length);
  }
}

export function CodeEditor({
  value,
  onChange,
  disabled,
  ariaLabel,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  ariaLabel: string;
}) {
  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const tokens = useMemo(() => tokenize(value), [value]);
  const lineCount = useMemo(() => value.split("\n").length, [value]);

  function syncScroll(target: HTMLTextAreaElement) {
    if (preRef.current) {
      preRef.current.scrollTop = target.scrollTop;
      preRef.current.scrollLeft = target.scrollLeft;
    }
    if (gutterRef.current) gutterRef.current.scrollTop = target.scrollTop;
  }

  return (
    <div className="hosting-editor">
      <div className="hosting-editor-gutter" ref={gutterRef} aria-hidden="true">
        {Array.from({ length: lineCount }, (_, i) => (
          <span key={i}>{i + 1}</span>
        ))}
      </div>
      <div className="hosting-editor-main">
        <pre
          className="hosting-editor-highlight"
          ref={preRef}
          aria-hidden="true"
        >
          <code>
            {tokens.map((token, i) =>
              token.kind === "plain" ? (
                token.text
              ) : (
                <span key={i} data-kind={token.kind}>
                  {token.text}
                </span>
              ),
            )}
            {"\n"}
          </code>
        </pre>
        <textarea
          className="hosting-editor-input"
          value={value}
          disabled={disabled}
          aria-label={ariaLabel}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          wrap="off"
          onChange={(e) => onChange(e.target.value)}
          onScroll={(e) => syncScroll(e.currentTarget)}
          onKeyDown={(e) => {
            if (e.key !== "Tab") return;
            e.preventDefault();
            const target = e.currentTarget;
            const { selectionStart, selectionEnd } = target;
            const next =
              value.slice(0, selectionStart) + "  " + value.slice(selectionEnd);
            onChange(next);
            requestAnimationFrame(() => {
              target.selectionStart = target.selectionEnd = selectionStart + 2;
            });
          }}
        />
      </div>
    </div>
  );
}
