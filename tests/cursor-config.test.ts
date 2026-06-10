import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { execFileSync } from 'child_process';
import { pathToFileURL } from 'url';

describe('Cursor MCP config generation', () => {
  it('defaults to router plus one direct group to stay under Cursor tool limits', () => {
    const dir = mkdtempSync(join(tmpdir(), 'g-mcp-cursor-'));
    const outPath = join(dir, 'mcp.json');

    execFileSync(process.execPath, ['scripts/generate-cursor-mcp.mjs', outPath], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        GODOT_MCP_PROJECT_ROOT: 'C:/Games/ExampleGodotProject',
        GODOT_MCP_GODOT_PATH: 'C:/Godot/Godot_v4.4_console.exe',
      },
    });

    const config = JSON.parse(readFileSync(outPath, 'utf8'));
    expect(Object.keys(config.mcpServers)).toEqual(['g-mcp-router', 'g-mcp-workspace']);
    expect(config.mcpServers['g-mcp-workspace'].env.GODOT_MCP_TOOL_GROUP).toBe('workspace');
    expect(config.mcpServers['g-mcp-router'].env.GODOT_MCP_GODOT_PATH).toBe('C:/Godot/Godot_v4.4_console.exe');
    expect(JSON.stringify(config.mcpServers['g-mcp-router'].env)).not.toContain('C:/Users/chibu');
  });

  it('chooses direct node paths for stable installs and npx for temporary npx caches', async () => {
    const setupModule = await import(pathToFileURL(join(process.cwd(), 'src/scripts/setup-agent.mjs')).href);

    expect(setupModule.isNpxTempPath('C:/Users/me/AppData/Local/npm-cache/_npx/abc/node_modules/g-mcp-server/dist/scripts')).toBe(true);
    expect(setupModule.isNpxTempPath('C:/Users/me/AppData/Roaming/npm/node_modules/g-mcp-server/dist/scripts')).toBe(false);

    expect(
      setupModule.resolveLaunchCommands({
        isDev: false,
        scriptDir: 'C:/Users/me/AppData/Roaming/npm/node_modules/g-mcp-server/dist/scripts',
        distIndex: 'C:/Users/me/AppData/Roaming/npm/node_modules/g-mcp-server/dist/index.js',
        distRouter: 'C:/Users/me/AppData/Roaming/npm/node_modules/g-mcp-server/dist/router.js',
      })
    ).toEqual({
      serverCmd: 'node',
      serverArgs: ['C:/Users/me/AppData/Roaming/npm/node_modules/g-mcp-server/dist/index.js'],
      routerCmd: 'node',
      routerArgs: ['C:/Users/me/AppData/Roaming/npm/node_modules/g-mcp-server/dist/router.js'],
    });

    expect(
      setupModule.resolveLaunchCommands({
        isDev: false,
        scriptDir: 'C:/Users/me/AppData/Local/npm-cache/_npx/abc/node_modules/g-mcp-server/dist/scripts',
        distIndex: 'C:/Users/me/AppData/Local/npm-cache/_npx/abc/node_modules/g-mcp-server/dist/index.js',
        distRouter: 'C:/Users/me/AppData/Local/npm-cache/_npx/abc/node_modules/g-mcp-server/dist/router.js',
      }).routerArgs
    ).toEqual(['-y', '-p', 'g-mcp-server', 'g-mcp-router']);
  });

  it('uses current Continue and Cline config locations and fields', () => {
    const setupSource = readFileSync('src/scripts/setup-agent.mjs', 'utf8');

    expect(setupSource).toContain("'.continue', 'mcpServers', 'g-mcp-server.yaml'");
    expect(setupSource).toContain('type: stdio');
    expect(setupSource).not.toContain('executable: serverCmd');
    expect(setupSource).toContain("'.cline', 'data', 'settings', 'cline_mcp_settings.json'");
    expect(setupSource).not.toContain("'globalStorage', 'saoudrizwan.claude-dev'");
  });

  it('keeps publishable helper scripts free of local paths and stale router names', () => {
    const callToolSource = readFileSync('scripts/call-tool.mjs', 'utf8');
    const cursorGeneratorSource = readFileSync('scripts/generate-cursor-mcp.mjs', 'utf8');

    expect(callToolSource).not.toContain('C:/Users/chibu');
    expect(callToolSource).toContain("envValue('GODOT_MCP_GODOT_PATH', 'GODOT_PATH')");
    expect(cursorGeneratorSource).not.toContain('gesso-router');
    expect(cursorGeneratorSource).toContain('g-mcp-router');
  });
});
