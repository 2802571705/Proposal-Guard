import type { Host } from '../types.js';

export function toolSucceeded(host: Host, event: string, raw: Record<string, unknown>): boolean | undefined {
  if (event === 'PostToolUseFailure' || raw.success === false || raw.is_error === true || raw.tool_error) return false;
  const result = raw.tool_response ?? raw.tool_output ?? raw.output;
  const tool = String(raw.tool_name ?? raw.tool ?? '').toLowerCase();
  const response = result && typeof result === 'object' ? result as Record<string, unknown> : undefined;
  if (host === 'dsh') {
    if (typeof raw.success === 'boolean') return raw.success;
    return typeof response?.isError === 'boolean' ? !response.isError : undefined;
  }
  if (response?.isError === true || response?.is_error === true || response?.success === false) return false;
  if (['bash', 'shell', 'shell_command', 'exec_command'].includes(tool)) {
    if (response?.interrupted === true || response?.timedOut === true || response?.timed_out === true) return false;
    const code = response?.exitCode ?? response?.exit_code;
    if (typeof code === 'number') return code === 0;
    if (host === 'codex' && typeof result === 'string') {
      const exit = result.match(/^(?:Chunk ID: [^\r\n]+\r?\n)?(?:Wall time: [^\r\n]+\r?\n)?Process exited with code (-?\d+)(?:\r?\n|$)/);
      if (exit) return Number(exit[1]) === 0;
    }
  }
  if (typeof raw.success === 'boolean') return raw.success;
  if (host === 'claude' && typeof result === 'string') {
    if (['bash', 'write', 'edit', 'multiedit', 'notebookedit'].includes(tool)) return false;
    return undefined;
  }
  return result === undefined ? undefined : true;
}
