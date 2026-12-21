import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractEntityQuery,
  isEntityOrFactQuery,
  searchPersonOrEntity,
} from './entitySearch';

test('extracts clean person/entity names from Bengali and English questions', () => {
  assert.equal(extractEntityQuery('তারেক রহমান কতদিন ধরে ক্ষমতায় আছে?'), 'তারেক রহমান');
  assert.equal(extractEntityQuery('Who is Muhammad Yunus?'), 'Muhammad Yunus');
  assert.equal(extractEntityQuery('Elon Musk সম্পর্কে বিস্তারিত বলো'), 'Elon Musk');
  assert.equal(isEntityOrFactQuery('তারেক রহমান কতদিন ধরে ক্ষমতায় আছে?'), true);
  assert.equal(isEntityOrFactQuery('Who is Sundar Pichai?'), true);
  assert.equal(isEntityOrFactQuery('today top news headlines'), false);
  assert.equal(isEntityOrFactQuery('Facebook trending today'), false);
});

test('returns verified Bengali Wikipedia summary when querying Bengali person name', async () => {
  const fakeFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('bn.wikipedia.org/w/api.php')) {
      return new Response(
        JSON.stringify({
          query: {
            search: [{ title: 'মুহাম্মদ ইউনূস', snippet: 'বাংলাদেশি অর্থনীতিবিদ' }],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.includes('bn.wikipedia.org/api/rest_v1/page/summary/')) {
      return new Response(
        JSON.stringify({
          title: 'মুহাম্মদ ইউনূস',
          description: 'বাংলাদেশি অর্থনীতিবিদ ও নোবেল বিজয়ী',
          extract: 'মুহাম্মদ ইউনূস একজন বাংলাদেশি সামাজিক উদ্যোক্তা, ব্যাংকার ও অর্থনীতিবিদ।',
          content_urls: { desktop: { page: 'https://bn.wikipedia.org/wiki/মুহাম্মদ_ইউনূস' } },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } });
  };

  const res = await searchPersonOrEntity('মুহাম্মদ ইউনূস সম্পর্কে বলো', fakeFetch);
  assert.equal(res.found, true);
  assert.equal(res.source, 'Wikipedia (BN)');
  assert.equal(res.title, 'মুহাম্মদ ইউনূস');
  assert.ok(res.extract.includes('অর্থনীতিবিদ'));
});
