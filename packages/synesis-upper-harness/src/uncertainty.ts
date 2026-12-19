/** Relay shares detection. Each arm decides whether to ask or proceed. */
function normalizeGapText(value: string): string {
  return value
    .replace(/^[-*]\s*/, "")
    .replace(/^whether\s+/i, "")
    .replace(/[?.]+$/g, "")
    .trim();
}

export function explicitUnknowns(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const blocks: string[] = [];
  let capturing = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (/^(?:i\s+am\s+not\s+sure|i'?m\s+not\s+sure|unknowns?|open\s+questions?|unclear)(?:\s+(?:about|include))?\s*:?$/i.test(line)) {
      capturing = true;
      continue;
    }
    if (!capturing) continue;
    if (!line) {
      if (blocks.length > 0) break;
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      blocks.push(line);
      continue;
    }
    break;
  }
  return blocks.map(normalizeGapText).filter((item) => item.length >= 8);
}
