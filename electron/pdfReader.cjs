/**
 * Lightweight, zero-dependency PDF text extractor for Electron main process.
 * Supports plain & FlateDecode content streams, Tj/TJ/'/" operators, PDF
 * escape sequences, and UTF-16BE hex strings without native build deps.
 */
const fs = require('node:fs');
const zlib = require('node:zlib');

function decodePdfLiteralString(raw) {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      i += 1;
      const next = raw[i];
      if (next === 'n') out += '\n';
      else if (next === 'r') out += '\r';
      else if (next === 't') out += '\t';
      else if (next === 'b') out += '\b';
      else if (next === 'f') out += '\f';
      else if (next === '(' || next === ')' || next === '\\') out += next;
      else if (next === '\r' && raw[i + 1] === '\n') i += 1;
      else if (next === '\n' || next === '\r') {
        // line continuation
      } else if (/[0-7]/.test(next)) {
        let oct = next;
        if (i + 1 < raw.length && /[0-7]/.test(raw[i + 1])) oct += raw[++i];
        if (i + 1 < raw.length && /[0-7]/.test(raw[i + 1])) oct += raw[++i];
        out += String.fromCharCode(parseInt(oct, 8));
      } else {
        out += next;
      }
    } else {
      out += ch;
    }
  }
  return out;
}

function decodePdfHexString(hexRaw) {
  const hex = hexRaw.replace(/[^0-9a-fA-F]/g, '');
  const padded = hex.length % 2 === 1 ? `${hex}0` : hex;
  if (!padded) return '';
  const bytes = Buffer.from(padded, 'hex');
  // UTF-16BE BOM
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    }
    return out;
  }
  return bytes.toString('latin1');
}

function extractTextFromPdfContent(content) {
  const parts = [];
  const btBlocks = content.match(/BT[\s\S]*?ET/g) || [content];

  for (const block of btBlocks) {
    let line = '';
    // Match TJ arrays: [(abc) -20 <4142>] TJ
    const tokenRe = /\(((?:\\.|[^\\()])*)\)\s*(?:Tj|'|")|<([0-9a-fA-F\s]+)>\s*(?:Tj|'|")|\[((?:\\.|[^\[\]])*)\]\s*TJ|\bT\*\b/g;
    let match;
    while ((match = tokenRe.exec(block)) !== null) {
      if (match[1] !== undefined) {
        line += decodePdfLiteralString(match[1]);
      } else if (match[2] !== undefined) {
        line += decodePdfHexString(match[2]);
      } else if (match[3] !== undefined) {
        const inner = match[3];
        const innerRe = /\(((?:\\.|[^\\()])*)\)|<([0-9a-fA-F\s]+)>|(-?\d+(?:\.\d+)?)/g;
        let im;
        while ((im = innerRe.exec(inner)) !== null) {
          if (im[1] !== undefined) line += decodePdfLiteralString(im[1]);
          else if (im[2] !== undefined) line += decodePdfHexString(im[2]);
          else if (im[3] !== undefined && Number(im[3]) < -180) line += ' ';
        }
      } else if (match[0] === 'T*') {
        if (line.trim()) {
          parts.push(line.trim());
          line = '';
        }
      }
    }
    if (line.trim()) parts.push(line.trim());
  }

  return parts.join('\n').replace(/[ \t]{2,}/g, ' ').trim();
}

function extractPdfTextFromBuffer(pdfBuffer, maxChars = 20000) {
  if (!Buffer.isBuffer(pdfBuffer) || pdfBuffer.length === 0) {
    return { ok: false, text: '', error: 'Empty PDF file.' };
  }
  const raw = pdfBuffer.toString('latin1');
  if (!raw.startsWith('%PDF-')) {
    return { ok: false, text: '', error: 'Selected file is not a valid PDF.' };
  }

  const chunks = [];
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match;
  let streamCount = 0;

  while ((match = streamRe.exec(raw)) !== null && streamCount < 250) {
    streamCount += 1;
    const headerStart = Math.max(0, match.index - 320);
    const header = raw.slice(headerStart, match.index);
    if (/\/Subtype\s*\/Image\b/i.test(header)) continue;

    const streamBuf = Buffer.from(match[1], 'latin1');
    let decoded = '';
    if (/\/FlateDecode\b/i.test(header)) {
      try {
        decoded = zlib.inflateSync(streamBuf).toString('latin1');
      } catch {
        continue;
      }
    } else {
      decoded = match[1];
    }

    if (decoded.includes('BT') || decoded.includes('Tj') || decoded.includes('TJ')) {
      const txt = extractTextFromPdfContent(decoded);
      if (txt) chunks.push(txt);
    }

    if (chunks.join('\n\n').length >= maxChars) break;
  }

  const combined = chunks.join('\n\n').replace(/\n{3,}/g, '\n\n').slice(0, maxChars).trim();
  if (!combined) {
    return {
      ok: false,
      text: '',
      error: 'No selectable text found (this PDF may be scanned images only).',
    };
  }
  return { ok: true, text: combined };
}

function readPdfFile(filePath, maxChars = 20000) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return { ok: false, text: '', error: 'Path is not a file.' };
    if (stat.size > 20 * 1024 * 1024) {
      return { ok: false, text: '', error: 'PDF exceeds 20 MB direct-read limit.' };
    }
    const buf = fs.readFileSync(filePath);
    return extractPdfTextFromBuffer(buf, maxChars);
  } catch (err) {
    return { ok: false, text: '', error: err instanceof Error ? err.message : 'PDF read error.' };
  }
}

module.exports = {
  extractPdfTextFromBuffer,
  readPdfFile,
};
