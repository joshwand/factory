// usage: node summarize.mjs <name>...  - concise result and init summary per run
import { readFileSync } from 'node:fs';
for (const n of process.argv.slice(2)) {
  const d = JSON.parse(readFileSync(`out/${n}.json`));
  const r = d.msgs.find((m) => m.type === 'result');
  const i = d.msgs.find((m) => m.subtype === 'init');
  const { usage, modelUsage, ...rest } = r || {};
  console.log('==', n, d.sid);
  console.log('result', JSON.stringify({ ...rest, result: String(rest.result ?? '').slice(0, 200), usage: usage && { in: usage.input_tokens, out: usage.output_tokens, cc: usage.cache_creation_input_tokens, cr: usage.cache_read_input_tokens }, permission_denials: rest.permission_denials?.length, subagent_stats: undefined, fast_mode_state: undefined }));
  if (i) console.log('init', JSON.stringify({ tools: i.tools, mcp: i.mcp_servers, slash: i.slash_commands?.length, slashNames: i.slash_commands, agents: i.agents?.length, skills: i.skills?.length, plugins: i.plugins, memoryPaths: i.memory_paths, keys: Object.keys(i) }));
  const tools = d.msgs.filter((m) => m.type === 'assistant').flatMap((m) => m.message.content.filter((c) => c.type === 'tool_use').map((c) => c.name));
  console.log('tool_uses', JSON.stringify(tools));
  const users = d.msgs.filter((m) => m.type === 'user').flatMap((m) => (Array.isArray(m.message.content) ? m.message.content : [])).filter((c) => c.is_error).map((c) => String(JSON.stringify(c.content)).slice(0, 200));
  if (users.length) console.log('tool errors', JSON.stringify(users));
}
