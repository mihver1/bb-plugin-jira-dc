/**
 * Minimal Markdown ⇄ Jira wiki markup for Data Center REST v2.
 * Descriptions and comments are plain strings (wiki), not ADF.
 */

const WIKI_ESCAPABLE = /[\\*_\[\]{}|]/;
const WIKI_ESCAPE_RE = /([\\*_\[\]{}|])/g;
const URL_START_RE = /^(?:https?:\/\/|ftp:\/\/|mailto:)/i;
const BARE_URL_RE = /^(?:https?:\/\/|ftp:\/\/|mailto:)[^\s<>[\]{}|"]+/i;

function escapeWiki(text: string): string {
  return text.replace(WIKI_ESCAPE_RE, "\\$1");
}

function isWordChar(char: string | undefined): boolean {
  return char !== undefined && /[A-Za-z0-9]/.test(char);
}

function trimBareUrl(raw: string): string {
  let end = raw.length;
  while (end > 0 && /[.,;:!?]/.test(raw[end - 1]!)) end -= 1;
  while (end > 0 && raw[end - 1] === ")") {
    const candidate = raw.slice(0, end);
    const opens = (candidate.match(/\(/g) ?? []).length;
    const closes = (candidate.match(/\)/g) ?? []).length;
    if (closes <= opens) break;
    end -= 1;
  }
  return raw.slice(0, end);
}

function safeWikiLinkTarget(url: string): string {
  // Jira parses [label|url] and [url] links literally; only encode delimiters
  // that would prematurely end or split the link. Keep underscores and query
  // parameters untouched (important for signatures and readable link text).
  return url
    .replace(/\\/g, "%5C")
    .replace(/\|/g, "%7C")
    .replace(/\[/g, "%5B")
    .replace(/\]/g, "%5D")
    .replace(/\{/g, "%7B")
    .replace(/\}/g, "%7D");
}

function findMarkdownLink(
  text: string,
  start: number,
): { label: string; url: string; end: number } | null {
  if (text[start] !== "[") return null;
  let labelEnd = -1;
  for (let i = start + 1; i < text.length; i += 1) {
    if (text[i] === "\\" && i + 1 < text.length) {
      i += 1;
      continue;
    }
    if (text[i] === "\n") return null;
    if (text[i] === "]" && text[i + 1] === "(") {
      labelEnd = i;
      break;
    }
  }
  if (labelEnd === -1) return null;

  const urlStart = labelEnd + 2;
  let depth = 1;
  let urlEnd = -1;
  for (let i = urlStart; i < text.length; i += 1) {
    if (text[i] === "\n") return null;
    if (text[i] === "(") depth += 1;
    if (text[i] === ")") {
      depth -= 1;
      if (depth === 0) {
        urlEnd = i;
        break;
      }
    }
  }
  if (urlEnd === -1) return null;

  const label = text.slice(start + 1, labelEnd);
  const url = text.slice(urlStart, urlEnd).trim();
  if (url.length === 0) return null;
  return { label, url, end: urlEnd + 1 };
}

/** Convert a small Markdown subset to Jira wiki markup. */
export function markdownToWiki(markdown: string): string {
  const source = markdown.replace(/\r\n/g, "\n").trim();
  if (source.length === 0) return "";

  const lines = source.split("\n");
  const out: string[] = [];
  let inCode = false;
  let codeLang = "";

  for (const line of lines) {
    const fence = line.match(/^```(\w*)\s*$/);
    if (fence) {
      if (inCode) {
        out.push("{code}");
        inCode = false;
        codeLang = "";
      } else {
        codeLang = fence[1] ?? "";
        out.push(codeLang.length > 0 ? `{code:${codeLang}}` : "{code}");
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      out.push(line);
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = Math.min(heading[1]!.length, 6);
      out.push(`h${level}. ${inlineMarkdownToWiki(heading[2]!)}`);
      continue;
    }

    const bullet = line.match(/^(\s*)[-*]\s+(.*)$/);
    if (bullet) {
      const depth = Math.floor(bullet[1]!.length / 2) + 1;
      out.push(`${"*".repeat(depth)} ${inlineMarkdownToWiki(bullet[2]!)}`);
      continue;
    }

    const numbered = line.match(/^(\s*)\d+\.\s+(.*)$/);
    if (numbered) {
      const depth = Math.floor(numbered[1]!.length / 2) + 1;
      out.push(`${"#".repeat(depth)} ${inlineMarkdownToWiki(numbered[2]!)}`);
      continue;
    }

    if (line.trim() === "") {
      out.push("");
      continue;
    }

    out.push(inlineMarkdownToWiki(line));
  }

  if (inCode) out.push("{code}");
  return out.join("\n");
}

function findClosingUnderscore(text: string, start: number): number {
  if (/\s/.test(text[start + 1] ?? "")) return -1;
  for (let i = start + 1; i < text.length; i += 1) {
    if (text[i] === "\\" && i + 1 < text.length) {
      i += 1;
      continue;
    }
    if (text[i] !== "_") continue;
    if (isWordChar(text[i + 1])) continue;
    if (i === start + 1 || /\s/.test(text[i - 1]!)) continue;
    return i;
  }
  return -1;
}

function findClosingStar(text: string, start: number, double: boolean): number {
  const marker = double ? "**" : "*";
  if (/\s/.test(text[start + marker.length] ?? "")) return -1;
  for (let i = start + marker.length; i < text.length; i += 1) {
    if (text[i] === "\\" && i + 1 < text.length) {
      i += 1;
      continue;
    }
    if (double) {
      if (text.startsWith("**", i)) {
        const inner = text.slice(start + 2, i);
        if (inner.length > 0 && !inner.includes("*") && !/\s/.test(text[i - 1]!)) return i;
      }
      continue;
    }
    if (text[i] !== "*") continue;
    if (text[i + 1] === "*") continue;
    const inner = text.slice(start + 1, i);
    if (inner.length > 0 && !inner.includes("*") && !/\s/.test(text[i - 1]!)) return i;
  }
  return -1;
}

function inlineMarkdownToWiki(text: string, allowLinks = true): string {
  let out = "";
  let i = 0;

  while (i < text.length) {
    const ch = text[i]!;

    if (ch === "\\" && i + 1 < text.length && WIKI_ESCAPABLE.test(text[i + 1]!)) {
      out += escapeWiki(text[i + 1]!);
      i += 2;
      continue;
    }

    if (ch === "`") {
      const end = text.indexOf("`", i + 1);
      if (end > i + 1) {
        out += `{{${text.slice(i + 1, end)}}}`;
        i = end + 1;
        continue;
      }
    }

    if (allowLinks && ch === "[") {
      const link = findMarkdownLink(text, i);
      if (link) {
        const label = inlineMarkdownToWiki(link.label, false);
        out += `[${label}|${safeWikiLinkTarget(link.url)}]`;
        i = link.end;
        continue;
      }
    }

    if (
      allowLinks &&
      !isWordChar(text[i - 1]) &&
      URL_START_RE.test(text.slice(i))
    ) {
      const urlMatch = BARE_URL_RE.exec(text.slice(i));
      if (urlMatch) {
        const url = trimBareUrl(urlMatch[0]);
        if (url.length > 0) {
          out += `[${safeWikiLinkTarget(url)}]`;
          i += url.length;
          continue;
        }
      }
    }

    if (ch === "*") {
      const boldEnd = text.startsWith("**", i) ? findClosingStar(text, i, true) : -1;
      if (boldEnd !== -1) {
        const inner = inlineMarkdownToWiki(text.slice(i + 2, boldEnd));
        out += `*${inner}*`;
        i = boldEnd + 2;
        continue;
      }
      const italicEnd = findClosingStar(text, i, false);
      if (italicEnd !== -1) {
        const inner = inlineMarkdownToWiki(text.slice(i + 1, italicEnd));
        out += `_${inner}_`;
        i = italicEnd + 1;
        continue;
      }
    }

    if (ch === "_" && !isWordChar(text[i - 1])) {
      if (text.startsWith("__", i) && !isWordChar(text[i - 1])) {
        const boldEnd = findClosingUnderscore(text, i + 1);
        if (boldEnd !== -1 && text[boldEnd + 1] === "_") {
          const inner = inlineMarkdownToWiki(text.slice(i + 2, boldEnd));
          out += `*${inner}*`;
          i = boldEnd + 2;
          continue;
        }
      }
      const italicEnd = findClosingUnderscore(text, i);
      if (italicEnd !== -1) {
        const inner = inlineMarkdownToWiki(text.slice(i + 1, italicEnd));
        out += `_${inner}_`;
        i = italicEnd + 1;
        continue;
      }
    }

    out += escapeWiki(ch);
    i += 1;
  }

  return out;
}

/** Convert Jira wiki markup (or plain text) to Markdown. */
export function wikiToMarkdown(value: unknown): string {
  if (typeof value !== "string") return "";
  const source = value.replace(/\r\n/g, "\n").trim();
  if (source.length === 0) return "";

  const lines = source.split("\n");
  const out: string[] = [];
  let inCode = false;

  for (const line of lines) {
    if (/^\{code(?::[^}]*)?\}$/i.test(line.trim())) {
      out.push("```");
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      out.push(line);
      continue;
    }

    const heading = line.match(/^h([1-6])\.\s+(.*)$/i);
    if (heading) {
      out.push(`${"#".repeat(Number(heading[1]))} ${inlineWikiToMarkdown(heading[2]!)}`);
      continue;
    }

    const bullet = line.match(/^(\*+)\s+(.*)$/);
    if (bullet) {
      out.push(`${"  ".repeat(bullet[1]!.length - 1)}- ${inlineWikiToMarkdown(bullet[2]!)}`);
      continue;
    }

    const numbered = line.match(/^(#+)\s+(.*)$/);
    if (numbered && !/^h[1-6]\./i.test(line)) {
      out.push(
        `${"  ".repeat(numbered[1]!.length - 1)}1. ${inlineWikiToMarkdown(numbered[2]!)}`,
      );
      continue;
    }

    out.push(inlineWikiToMarkdown(line));
  }

  if (inCode) out.push("```");
  return out.join("\n").trim();
}

function findWikiLink(
  text: string,
  start: number,
): { content: string; end: number; label?: string; target?: string } | null {
  if (text[start] !== "[") return null;
  for (let i = start + 1; i < text.length; i += 1) {
    if (text[i] === "\\" && i + 1 < text.length) {
      i += 1;
      continue;
    }
    if (text[i] !== "]") continue;
    const content = text.slice(start + 1, i);
    let pipe = -1;
    for (let j = 0; j < content.length; j += 1) {
      if (content[j] === "\\" && j + 1 < content.length) {
        j += 1;
        continue;
      }
      if (content[j] === "|") {
        pipe = j;
        break;
      }
    }
    if (pipe !== -1) {
      return {
        content,
        label: content.slice(0, pipe),
        target: content.slice(pipe + 1),
        end: i + 1,
      };
    }
    if (URL_START_RE.test(content)) {
      return { content, target: content, end: i + 1 };
    }
    return null;
  }
  return null;
}

function findClosingWikiUnderscore(text: string, start: number): number {
  if (/\s/.test(text[start + 1] ?? "")) return -1;
  for (let i = start + 1; i < text.length; i += 1) {
    if (text[i] === "\\" && i + 1 < text.length) {
      i += 1;
      continue;
    }
    if (text[i] !== "_") continue;
    if (i === start + 1 || /\s/.test(text[i - 1]!)) continue;
    if (isWordChar(text[i + 1])) continue;
    return i;
  }
  return -1;
}

function findClosingWikiStar(text: string, start: number): number {
  if (/\s/.test(text[start + 1] ?? "")) return -1;
  for (let i = start + 1; i < text.length; i += 1) {
    if (text[i] === "\\" && i + 1 < text.length) {
      i += 1;
      continue;
    }
    if (text[i] !== "*") continue;
    if (i === start + 1 || /\s/.test(text[i - 1]!)) continue;
    return i;
  }
  return -1;
}

function inlineWikiToMarkdown(text: string): string {
  let out = "";
  let i = 0;

  while (i < text.length) {
    const ch = text[i]!;

    if (ch === "\\" && i + 1 < text.length && WIKI_ESCAPABLE.test(text[i + 1]!)) {
      out += text[i + 1]!;
      i += 2;
      continue;
    }

    if (ch === "{" && text.startsWith("{{", i)) {
      const end = text.indexOf("}}", i + 2);
      if (end > i + 2) {
        out += `\`${text.slice(i + 2, end)}\``;
        i = end + 2;
        continue;
      }
    }

    if (ch === "[") {
      const link = findWikiLink(text, i);
      if (link) {
        if (link.label !== undefined) {
          out += `[${inlineWikiToMarkdown(link.label)}](${link.target ?? ""})`;
        } else {
          out += link.target ?? "";
        }
        i = link.end;
        continue;
      }
    }

    if (!isWordChar(text[i - 1]) && URL_START_RE.test(text.slice(i))) {
      const urlMatch = BARE_URL_RE.exec(text.slice(i));
      if (urlMatch) {
        const url = trimBareUrl(urlMatch[0]);
        if (url.length > 0) {
          out += url;
          i += url.length;
          continue;
        }
      }
    }

    if (ch === "*") {
      const boldEnd = findClosingWikiStar(text, i);
      if (boldEnd !== -1) {
        out += `**${inlineWikiToMarkdown(text.slice(i + 1, boldEnd))}**`;
        i = boldEnd + 1;
        continue;
      }
    }

    if (ch === "_" && !isWordChar(text[i - 1])) {
      const italicEnd = findClosingWikiUnderscore(text, i);
      if (italicEnd !== -1) {
        out += `*${inlineWikiToMarkdown(text.slice(i + 1, italicEnd))}*`;
        i = italicEnd + 1;
        continue;
      }
    }

    out += ch;
    i += 1;
  }

  return out;
}
