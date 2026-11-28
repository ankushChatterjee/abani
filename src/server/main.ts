// Standalone entry: `node dist/server.mjs`
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { APP_NAME } from '../shared/protocol';
import { startServer } from './index';

const here = path.dirname(fileURLToPath(import.meta.url));
try {
  const s = await startServer({ rendererDir: path.join(here, 'renderer'), log: (m) => console.error(m) });
  console.log(`${APP_NAME} server running`);
  console.log(`  Studio (open in a browser): ${s.url}`);
  console.log(`  MCP endpoint:               ${s.mcpUrl}`);
  console.log(`  Saved files:                ${s.outputDir}`);
  console.log('');
  console.log('Connect Claude Code:');
  console.log(`  claude mcp add --transport http ${APP_NAME} ${s.mcpUrl}`);
  console.log('Stdio-only clients (Claude Desktop): command "node", args ["' + path.join(here, 'bridge.mjs') + '"]');
  const stop = () => void s.close().finally(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
