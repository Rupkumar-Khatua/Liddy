/**
 * Shared output hygiene helpers to strip stray markdown asterisks, noise punctuation,
 * and unsolicited promotional branding from generated reports, slides, CSVs, and chats.
 */

const UNSOLICITED_BRAND_PATTERNS: RegExp[] = [
  /Compiled automatically by Liddy AI CFO Agent/gi,
  /Autonomous CFO Audit\s*&\s*Document Intelligence/gi,
  /LIDDY AI CFO\s*[|—-]\s*FINANCIAL INTELLIGENCE BRIEF/gi,
  /LIDDY AI CFO\s*[|—-]\s*CONTINUATION/gi,
  /Liddy Financial Workspace\s*[|—-]\s*Confidential Executive Report/gi,
  /\s*[·•-]\s*Liddy Vision Studio/gi,
  /via Liddy Vision Studio/gi,
  /Liddy Financial CSV Dashboard/gi,
  /Liddy Executive Financial Report/gi,
  /\bLiddy AI CFO\b/gi,
  /\bLiddy Vision Studio\b/gi,
];

export function stripUnsolicitedBranding(raw: unknown): string {
  let out = String(raw ?? '');
  for (const pat of UNSOLICITED_BRAND_PATTERNS) {
    out = out.replace(pat, '');
  }
  return out.replace(/\s{2,}/g, ' ').trim();
}

export function cleanReportLine(raw: unknown): string {
  let text = String(raw ?? '');
  if (!text) return '';

  text = stripUnsolicitedBranding(text);

  // Convert line-leading markdown headings or bullet asterisks cleanly
  text = text
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/^\s*[•·]+\s*/gm, '')
    .replace(/^\s*\*+\s+/gm, '')
    .replace(/```[a-zA-Z0-9_-]*\s*/g, '')
    .replace(/```/g, '');

  // Unwrap emphasis pairs (**bold**, __bold__, *italic*) repeatedly
  for (let i = 0; i < 3; i++) {
    text = text
      .replace(/\*{1,3}([^*\n]+?)\*{1,3}/g, '$1')
      .replace(/_{2,3}([^_\n]+?)_{2,3}/g, '$1')
      .replace(/`([^`\n]+?)`/g, '$1');
  }

  // Remove any remaining stray asterisks or leading blockquote/divider markers
  text = text
    .replace(/\*{2,}/g, '')
    .replace(/(^|[\s(\["'])\*(?=\S)/g, '$1')
    .replace(/(?<=\S)\*(?=$|[\s.,;:!?)\]"'])/g, '')
    .replace(/\*/g, '')
    .replace(/^\s*[-_]{3,}\s*$/gm, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  return text;
}

export function cleanGeneratedText(raw: unknown): string {
  const input = String(raw ?? '');
  if (!input.trim()) return '';

  const lines = input.split('\n');
  let inCodeBlock = false;
  const cleanedLines: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (trimmed.startsWith('```')) {
      inCodeBlock = !inCodeBlock;
      continue;
    }

    if (inCodeBlock) {
      cleanedLines.push(rawLine);
      continue;
    }

    // Preserve markdown table dividers without altering pipes
    if (trimmed.startsWith('|') && /^\|[\s:|-]+\|$/.test(trimmed)) {
      cleanedLines.push(trimmed);
      continue;
    }

    // Remove pure asterisk/dash divider lines (***, ---, ___)
    if (/^[-*_]{3,}$/.test(trimmed)) {
      continue;
    }

    let line = stripUnsolicitedBranding(rawLine);

    // Preserve clean list structure while removing bullet asterisks (* item -> - item)
    const leadingIndent = line.match(/^\s*/)?.[0] || '';
    const withoutIndent = line.slice(leadingIndent.length);

    if (/^\*+\s+/.test(withoutIndent)) {
      const body = withoutIndent.replace(/^\*+\s+/, '');
      line = `${leadingIndent}- ${cleanInlineAsterisks(body)}`;
    } else if (/^[-•·]\s+/.test(withoutIndent)) {
      const body = withoutIndent.replace(/^[-•·]\s+/, '');
      line = `${leadingIndent}- ${cleanInlineAsterisks(body)}`;
    } else if (/^\d+\.\s+/.test(withoutIndent)) {
      const prefix = withoutIndent.match(/^\d+\.\s+/)?.[0] || '';
      const body = withoutIndent.slice(prefix.length);
      line = `${leadingIndent}${prefix}${cleanInlineAsterisks(body)}`;
    } else if (/^#{1,6}\s+/.test(withoutIndent)) {
      const prefix = withoutIndent.match(/^#{1,6}\s+/)?.[0] || '';
      const body = withoutIndent.slice(prefix.length);
      line = `${prefix}${cleanInlineAsterisks(body)}`;
    } else {
      line = cleanInlineAsterisks(line);
    }

    cleanedLines.push(line);
  }

  return cleanedLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function cleanInlineAsterisks(text: string): string {
  let out = String(text || '');
  // Unwrap balanced emphasis markers cleanly
  for (let i = 0; i < 3; i++) {
    out = out
      .replace(/\*{2,3}([^*\n]+?)\*{2,3}/g, '$1')
      .replace(/\*([^*\n]+?)\*/g, '$1');
  }
  // Remove any leftover unpaired or noisy asterisks
  out = out.replace(/\*/g, '');
  return out;
}
