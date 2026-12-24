import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CUSTOM_TSX_TEMPLATES,
  compileCustomRemotionTsx,
  prepareCustomTsxSource,
  transpileCustomTsx,
} from './customTsxRunner';

test('prepareCustomTsxSource strips imports and normalizes default export function', () => {
  const sample = `
import { AbsoluteFill, useCurrentFrame } from 'remotion';
export default function HeroScene() {
  const frame = useCurrentFrame();
  return <AbsoluteFill>{frame}</AbsoluteFill>;
}
`;
  const prep = prepareCustomTsxSource(sample);
  assert.equal(prep.exportName, 'HeroScene');
  assert.ok(!prep.body.includes("from 'remotion'"));
  assert.ok(prep.body.includes('return HeroScene;'));
});

test('transpileCustomTsx compiles all built-in starter templates cleanly', () => {
  for (const tpl of CUSTOM_TSX_TEMPLATES) {
    const res = transpileCustomTsx(tpl.code);
    assert.equal(res.ok, true, `Template ${tpl.id} failed: ${res.error}`);
    assert.ok(res.jsCode && res.jsCode.includes('React.createElement'));
  }
});

test('transpileCustomTsx blocks unsafe eval/require/dynamic import patterns', () => {
  assert.equal(
    transpileCustomTsx('export default function Bad(){ return eval("1"); }').ok,
    false,
  );
  assert.equal(
    transpileCustomTsx('export default function Bad(){ return require("fs"); }').ok,
    false,
  );
  assert.equal(
    transpileCustomTsx('export default function Bad(){ return import("./x"); }').ok,
    false,
  );
});

test('transpileCustomTsx returns clear error when no component is exported', () => {
  const res = transpileCustomTsx('const x = 42;');
  assert.equal(res.ok, false);
  assert.match(res.error || '', /Export a React component/i);
});

test('transpileCustomTsx compiles named export arrow component with TypeScript types', () => {
  const res = transpileCustomTsx(
    'export const Banner = ({ label }: { label: string }) => <div>{label}</div>;',
  );
  assert.equal(res.ok, true);
  assert.equal(res.exportName, 'Banner');
  assert.ok(res.jsCode?.includes('return Banner;'));
});

test('built-in TSX templates create runnable components in strict mode', () => {
  for (const tpl of CUSTOM_TSX_TEMPLATES) {
    const result = compileCustomRemotionTsx(tpl.code, {});
    assert.equal(result.ok, true, result.error);
    assert.equal(typeof result.Component, 'function');
  }
});
