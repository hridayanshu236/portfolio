// PreToolUse hook: blocks any push that would land on main, because GitHub Pages redeploys the live site from it.
// Changes go through a branch and a pull request instead. Exit 2 stops the command and tells Claude why.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

let input = {};
try { input = JSON.parse(fs.readFileSync(0, 'utf8')); } catch { process.exit(0); }
// Drop quotes around single words, and drop longer quoted text such as commit messages.
const command = String(input.tool_input?.command || '').replace(/(["'])([^"'\s]*)\1/g, '$2').replace(/"[^"]*"|'[^']*'/g, 'TEXT');

const currentBranch = () => {
  try { return execFileSync('git', ['branch', '--show-current'], { cwd: input.cwd || process.cwd(), encoding: 'utf8' }).trim(); }
  catch { return ''; }
};
const isMain = ref => /^\+?(?:.*:)?(?:refs\/heads\/)?main$/.test(ref);

function landsOnMain(segment) {
  const push = segment.match(/^[\s&(]*(?:(?:\w+=\S*|sudo|time|command)\s+)*git(?:\.exe)?\s+(?:-\S+\s+(?:[^-\s]\S*\s+)?)*?push\b(.*)$/);
  if (!push) return false;
  const args = push[1].trim().split(/\s+/).filter(Boolean);
  if (args.some(a => a === '--all' || a === '--mirror' || a === '--branches')) return true;
  const [, ...refs] = args.filter(a => !/^-|^\d?>/.test(a)); // the first plain word is the remote
  if (refs.some(isMain)) return true;
  // No branch named, or HEAD: the branch we're on is what gets pushed.
  const usesCurrent = !refs.length || refs.some(r => r === 'HEAD' || r === '@');
  return usesCurrent && (currentBranch() === 'main' || /\b(?:checkout|switch)\s+main\b/.test(command));
}

if (command.split(/&&|\|\||[;|\n]/).some(landsOnMain)) {
  console.error('Blocked: this would push to main, which redeploys the live site straight away. Push a branch and open a pull request instead.');
  process.exit(2);
}
