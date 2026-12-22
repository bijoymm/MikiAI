import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTrendsCsv,
  buildTrendsMarkdown,
  createTextArtifact,
  escapeCsvCell,
  formatBytes,
} from './fileArtifacts';
import type { TrendItem } from './liveTrends';

const SAMPLE_ITEMS: TrendItem[] = [
  {
    id: 't1',
    platform: 'Prothom Alo',
    edition: 'BD',
    category: 'politics',
    title: 'Sample headline, with "quotes"',
    summary: '=SUM(A1:A2) potential formula text',
    url: 'https://www.prothomalo.com/example',
    publishedAt: '10m ago',
  },
];

test('escapeCsvCell neutralizes spreadsheet formulas and quotes safely', () => {
  assert.equal(escapeCsvCell('=1+1'), '"\'=1+1"');
  assert.equal(escapeCsvCell('hello "world"'), '"hello ""world"""');
  assert.equal(escapeCsvCell('বাংলা শিরোনাম'), '"বাংলা শিরোনাম"');
});

test('buildTrendsCsv and buildTrendsMarkdown produce structured exports', () => {
  const csv = buildTrendsCsv(SAMPLE_ITEMS);
  assert.match(csv, /"Platform","Edition","Category","Title","Summary","Published","URL"/);
  assert.match(csv, /"Prothom Alo"/);
  assert.match(csv, /"\'=SUM\(A1:A2\) potential formula text"/);

  const md = buildTrendsMarkdown('Daily Headlines', SAMPLE_ITEMS);
  assert.match(md, /^# Daily Headlines/);
  assert.match(md, /## 1\. Sample headline/);
  assert.match(md, /https:\/\/www\.prothomalo\.com\/example/);
});

test('createTextArtifact builds valid metadata and computes UTF-8 byte size', () => {
  const artifact = createTextArtifact({
    title: 'Agency Report: 2026',
    contentText: 'বাংলা রিপোর্ট content',
    fileExt: 'md',
    sourceAgent: 'research',
  });
  assert.match(artifact.filename, /\.md$/);
  assert.equal(artifact.mimeType, 'text/markdown;charset=utf-8');
  assert.ok(artifact.sizeBytes > 'বাংলা রিপোর্ট content'.length);
  assert.equal(formatBytes(artifact.sizeBytes), `${artifact.sizeBytes} B`);
  assert.equal(formatBytes(2048), '2.0 KB');
});
