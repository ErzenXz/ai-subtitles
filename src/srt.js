// Minimal SRT parser/serializer. Tolerant of WebVTT-ish files (strips WEBVTT header).
// Cues: { index, start, end, text }

function stripBom(s) {
  return s.replace(/^\uFEFF/, "");
}

function normalizeNewlines(s) {
  return s.replace(/\r\n?/g, "\n");
}

function vttToSrtTimestamps(s) {
  // VTT uses '.' separator for ms; SRT uses ','.
  return s.replace(
    /(\d{2}:\d{2}:\d{2})\.(\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2})\.(\d{3})/g,
    "$1,$2 --> $3,$4",
  );
}

function parseSRT(input) {
  let text = normalizeNewlines(stripBom(String(input)));
  // Strip WEBVTT header if present
  if (/^WEBVTT/i.test(text)) {
    text = text.replace(/^WEBVTT[^\n]*\n+/i, "");
    text = vttToSrtTimestamps(text);
  }
  const blocks = text.split(/\n{2,}/);
  const cues = [];
  let idx = 0;
  for (const blockRaw of blocks) {
    const block = blockRaw.trim();
    if (!block) continue;
    const lines = block.split("\n");
    let i = 0;
    // optional numeric index line
    if (/^\d+$/.test(lines[0])) i = 1;
    if (!lines[i]) continue;
    const tsMatch = lines[i].match(
      /(\d{2}:\d{2}:\d{2}[,.]\d{1,3})\s*-->\s*(\d{2}:\d{2}:\d{2}[,.]\d{1,3})/,
    );
    if (!tsMatch) continue;
    const start = tsMatch[1].replace(".", ",");
    const end = tsMatch[2].replace(".", ",");
    const textLines = lines.slice(i + 1);
    if (!textLines.length) continue;
    cues.push({
      index: ++idx,
      start,
      end,
      text: textLines.join("\n").trim(),
    });
  }
  return cues;
}

function serializeSRT(cues) {
  return cues
    .map((c, i) => {
      return `${i + 1}\n${c.start} --> ${c.end}\n${c.text}\n`;
    })
    .join("\n");
}

// Strip common HTML/style tags from cues but preserve <i>/<b>/<u> if you want.
// Here we keep them — translators handle inline tags fine if instructed.

module.exports = { parseSRT, serializeSRT };
