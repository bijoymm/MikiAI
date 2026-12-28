const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');

function within(root, target) {
  const relative = path.relative(root, target);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

async function realTarget(target) {
  try {
    return await fs.realpath(target);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    const parent = path.dirname(target);
    if (parent === target) throw err;
    try {
      await fs.lstat(target);
    } catch (missing) {
      if (missing.code === 'ENOENT') return path.join(await realTarget(parent), path.basename(target));
      throw missing;
    }
    throw new Error('The path contains a broken symbolic link.');
  }
}

async function resolveWorkspacePath(workspace, filename) {
  if (typeof filename !== 'string' || !filename || /[\0\r\n]/.test(filename)) throw new Error('Enter a file or folder path.');
  if (process.platform === 'win32') {
    const { root } = path.parse(filename);
    if (/^\\\\[.?]\\/.test(filename) || (root && !path.isAbsolute(filename)) ||
        filename.slice(root.length).split(/[\\/]/).some((part) => /[<>:"|?*]|^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part) ||
          (part !== '.' && part !== '..' && /[. ]$/.test(part)))) {
      throw new Error('Invalid Windows path.');
    }
  }
  if (path.isAbsolute(filename)) return realTarget(path.resolve(filename));
  if (!workspace) throw new Error('Choose a workspace or provide an absolute path.');
  const root = await fs.realpath(workspace);
  const requested = path.resolve(root, filename);
  if (!within(root, requested)) throw new Error('Relative paths must stay within the selected workspace.');
  const target = await realTarget(requested);
  if (!within(root, target)) throw new Error('The relative path links outside the workspace. Use its absolute path to access it directly.');
  return target;
}

async function listWorkspace(workspace, filename = '.') {
  const target = await resolveWorkspacePath(workspace, filename);
  const entries = [];
  const directory = await fs.opendir(target);
  for await (const entry of directory) {
    entries.push({ name: entry.name, type: entry.isDirectory() ? 'directory' : entry.isSymbolicLink() ? 'link' : 'file' });
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  return {
    ok: true,
    output: entries.map(({ name, type }) => type + '\t' + name).join('\n') || 'Directory is empty.',
    data: { path: target, entries },
  };
}

async function readWorkspace(workspace, filename, offset = 0, maxBytes = 65536) {
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('Read offset must be a non-negative byte offset.');
  if (!Number.isInteger(maxBytes) || maxBytes < 4 || maxBytes > 65536) throw new Error('Read size must be between 4 and 65536 bytes.');
  const target = await resolveWorkspacePath(workspace, filename);
  if (!(await fs.stat(target)).isFile()) throw new Error('The path must name a regular file.');
  const file = await fs.open(target, 'r');
  try {
    const stat = await file.stat();
    const chunk = Buffer.alloc(maxBytes);
    const { bytesRead } = await file.read(chunk, 0, chunk.length, offset);
    const bytes = chunk.subarray(0, bytesRead);
    if (bytes.includes(0)) throw new Error('The text reader supports UTF-8 files.');
    const decoder = new StringDecoder('utf8');
    let output = decoder.write(bytes);
    const eof = offset + bytesRead >= stat.size || !bytesRead;
    if (eof) output += decoder.end();
    const decoded = Buffer.from(output, 'utf8');
    if (!decoded.equals(bytes.subarray(0, decoded.length))) throw new Error('The file content or requested offset is not valid UTF-8.');
    const nextOffset = eof ? null : offset + decoded.length;
    return { ok: true, output, data: { path: target, size: stat.size, nextOffset } };
  } finally {
    await file.close();
  }
}

async function writeWorkspace(workspace, filename, content) {
  if (typeof content !== 'string') throw new Error('File content must be a string.');
  const target = await resolveWorkspacePath(workspace, filename);
  const prior = await fs.stat(target).catch((err) => {
    if (err.code !== 'ENOENT') throw err;
    return null;
  });
  if (prior && !prior.isFile()) throw new Error('The destination must be a regular file.');
  await fs.mkdir(path.dirname(target), { recursive: true });
  const temporary = path.join(path.dirname(target), '.miki-' + randomUUID() + '.tmp');
  try {
    await fs.writeFile(temporary, content, { encoding: 'utf8', flag: 'wx', mode: prior ? prior.mode & 0o777 : 0o666 });
    await fs.rename(temporary, target);
  } finally {
    await fs.unlink(temporary).catch((err) => { if (err.code !== 'ENOENT') throw err; });
  }
  return { ok: true, output: (prior ? 'Updated ' : 'Created ') + target, data: { path: target } };
}

async function runWorkspaceCommand(workspace, command, cwd) {
  if (typeof command !== 'string' || !command.trim() || command.includes('\0')) throw new Error('Enter a shell command.');
  const directory = await resolveWorkspacePath(workspace, cwd ?? '.');
  if (!(await fs.stat(directory)).isDirectory()) throw new Error('Command working directory must exist.');
  const isWindows = process.platform === 'win32';
  const executable = isWindows ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : '/bin/sh';
  const script = "$ProgressPreference = 'SilentlyContinue'; [Console]::OutputEncoding = [Text.Encoding]::UTF8;\n" + command;
  const args = isWindows
    ? ['-NoLogo', '-NoProfile', '-NonInteractive', '-OutputFormat', 'Text', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')]
    : ['-c', command];
  return new Promise((resolve) => {
    execFile(executable, args, { cwd: directory, windowsHide: true, timeout: 60000, maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => resolve({
        ok: !error,
        output: [stdout.trimEnd(), stderr.trimEnd(), error && (typeof error.code === 'number'
          ? 'Exit code: ' + error.code
          : error.killed ? 'Command timed out.' : 'Command failed: ' + (error.code || 'unknown error'))].filter(Boolean).join('\n') || 'Command completed.',
        data: { cwd: directory, exitCode: error ? error.code ?? null : 0 },
      }));
  });
}

module.exports = { listWorkspace, readWorkspace, writeWorkspace, runWorkspaceCommand };
