import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanTextForSpeech,
  getSpeechRecognitionErrorMessage,
  pickPreferredVoice,
} from './speechService';

test('cleanTextForSpeech removes markdown syntax and normalizes whitespace', () => {
  const input = '## Daily **Briefing**\nUse `status` — *all systems* [online](https://example.com).';
  assert.equal(
    cleanTextForSpeech(input),
    'Daily Briefing Use status — all systems online.'
  );
  assert.equal(cleanTextForSpeech('```js\nconsole.log(1)\n``` Ready.'), 'Ready.');
});

test('pickPreferredVoice selects natural English voices cleanly', () => {
  const voices = [
    { name: 'French Default', lang: 'fr-FR' },
    { name: 'English Basic', lang: 'en-GB' },
    { name: 'Google US English', lang: 'en-US' },
  ];
  assert.equal(pickPreferredVoice(voices)?.name, 'Google US English');
  assert.equal(pickPreferredVoice([]), null);
});

test('getSpeechRecognitionErrorMessage returns friendly operator messages', () => {
  assert.match(getSpeechRecognitionErrorMessage('not-allowed'), /permission/i);
  assert.match(getSpeechRecognitionErrorMessage('no-speech'), /no speech/i);
  assert.match(getSpeechRecognitionErrorMessage('audio-capture'), /microphone/i);
  assert.match(getSpeechRecognitionErrorMessage('network'), /network/i);
  assert.match(getSpeechRecognitionErrorMessage('aborted'), /cancel/i);
});
