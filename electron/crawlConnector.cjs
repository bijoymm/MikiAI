const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const { validateEndpoint, resolveEndpoint } = require('./mcpNetwork.cjs');
const exec = promisify(execFile);
const crawler = [
  'import asyncio, sys',
  'from crawl4ai import AsyncWebCrawler',
  'async def run():',
  '    async with AsyncWebCrawler() as crawler:',
  '        result = await crawler.arun(url=sys.argv[1])',
  '        if not result.success:',
  '            raise RuntimeError("Crawl failed")',
  '        content = getattr(result.markdown, "raw_markdown", None) or str(result.markdown or "")',
  '        print(content[:24000])',
  'asyncio.run(run())',
].join('\n');

const tool = {
  name: 'crawl_markdown',
  inputSchema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'], additionalProperties: false },
};

async function openCrawlConnector(command, signal) {
  if (!command) throw new Error('Python is unavailable.');
  const options = { windowsHide: true, maxBuffer: 256 * 1024, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } };
  await exec(command, ['-c', 'import importlib.util,sys;sys.exit(importlib.util.find_spec("crawl4ai") is None)'],
    { ...options, signal, timeout: 5000 });
  return {
    async call(args, callSignal) {
      const url = validateEndpoint(args.url, false, true);
      await resolveEndpoint(url);
      callSignal.throwIfAborted();
      try {
        const { stdout } = await exec(command, ['-c', crawler, url.href], { ...options, signal: callSignal });
        return { content: [{ type: 'text', text: stdout.trim().slice(0, 24000) }] };
      } catch (error) {
        callSignal.throwIfAborted();
        return { isError: true, content: [{ type: 'text', text: 'Crawl4AI could not render this page. Check its browser setup.' }] };
      }
    },
  };
}
module.exports = { openCrawlConnector, tool };
