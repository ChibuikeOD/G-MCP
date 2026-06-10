#!/usr/bin/env node
/**
 * Gesso MCP Server Setup Wizard for Coding Agents.
 * Automates configuring Claude Desktop, Cursor, Windsurf, Cline, and Continue.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync, cpSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { homedir, platform } from 'os';
import readline from 'readline';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(join(__dirname, '..', '..')); // relative to dist/scripts/
const distIndex = join(root, 'dist', 'index.js').replace(/\\/g, '/');
const distRouter = join(root, 'dist', 'router.js').replace(/\\/g, '/');

// Optional default path from the user's environment.
const defaultGodotPath = process.env.GODOT_MCP_GODOT_PATH || process.env.GODOT_PATH || '';

// Helper for readline prompts
function askQuestion(query) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) =>
    rl.question(query, (ans) => {
      rl.close();
      resolve(ans.trim());
    })
  );
}

// Find sibling Godot projects
function findGodotProjects() {
  const parentDir = resolve(join(root, '..'));
  const projects = [];
  try {
    const entries = readdirSync(parentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        const projectFile = join(parentDir, entry.name, 'project.godot');
        if (existsSync(projectFile)) {
          projects.push({
            name: entry.name,
            path: join(parentDir, entry.name).replace(/\\/g, '/'),
          });
        }
      }
    }
  } catch (err) {
    console.error('Error scanning for sibling Godot projects:', err.message);
  }
  return projects;
}

// Merge configuration helper
function mergeJsonConfig(filePath, key, newConfig) {
  let data = {};
  if (existsSync(filePath)) {
    try {
      data = JSON.parse(readFileSync(filePath, 'utf8'));
    } catch (e) {
      console.warn(`Warning: Could not parse existing JSON at ${filePath}. Creating new.`);
    }
  } else {
    // Ensure parent dir exists
    mkdirSync(dirname(filePath), { recursive: true });
  }

  if (!data.mcpServers) {
    data.mcpServers = {};
  }
  
  if (Array.isArray(newConfig)) {
    // Some formats like Continue use arrays
    if (!Array.isArray(data.mcpServers)) {
      data.mcpServers = [];
    }
    // Remove existing g-mcp server if any
    data.mcpServers = data.mcpServers.filter(s => s.name !== key);
    data.mcpServers.push(...newConfig);
  } else {
    // Object-based configs (Claude, Cursor, Windsurf, Cline)
    for (const [sKey, sVal] of Object.entries(newConfig)) {
      data.mcpServers[sKey] = sVal;
    }
  }

  writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  console.log(`Successfully configured ${filePath}`);
}

function yamlScalar(value) {
  return JSON.stringify(String(value));
}

function writeContinueMcpConfig(filePath, command, args, env) {
  mkdirSync(dirname(filePath), { recursive: true });
  const lines = [
    'name: G-MCP Server',
    'version: 0.1.0',
    'schema: v1',
    'mcpServers:',
    '  - name: G-MCP Server',
    '    type: stdio',
    `    command: ${yamlScalar(command)}`,
    '    args:',
    ...args.map((arg) => `      - ${yamlScalar(arg)}`),
    '    env:',
    ...Object.entries(env).map(([key, value]) => `      ${key}: ${yamlScalar(value)}`),
    '',
  ];
  writeFileSync(filePath, `${lines.join('\n')}`, 'utf8');
  console.log(`Successfully configured ${filePath}`);
}

export function isNpxTempPath(path) {
  const normalized = String(path || '').replace(/\\/g, '/').toLowerCase();
  return (
    normalized.includes('/_npx/') ||
    normalized.includes('/npm-cache/_npx/') ||
    normalized.includes('/npx-cache/') ||
    (normalized.includes('/temp/') && normalized.includes('/npx'))
  );
}

export function resolveLaunchCommands({ isDev, scriptDir, distIndex, distRouter }) {
  const useDirectNode = isDev || !isNpxTempPath(scriptDir);
  return {
    serverCmd: useDirectNode ? 'node' : 'npx',
    serverArgs: useDirectNode ? [distIndex] : ['-y', 'g-mcp-server'],
    routerCmd: useDirectNode ? 'node' : 'npx',
    routerArgs: useDirectNode ? [distRouter] : ['-y', '-p', 'g-mcp-server', 'g-mcp-router'],
  };
}

function sameScriptPath(left, right) {
  const resolvedLeft = resolve(left);
  const resolvedRight = resolve(right);
  return platform() === 'win32'
    ? resolvedLeft.toLowerCase() === resolvedRight.toLowerCase()
    : resolvedLeft === resolvedRight;
}

async function main() {
  console.log('\n=================================================');
  console.log('🤖 GESSO MCP SERVER AGENT SETUP WIZARD 🤖');
  console.log('=================================================\n');

  // 1. Resolve Godot project
  const projects = findGodotProjects();
  let selectedProject = '';

  if (projects.length > 0) {
    console.log('Detected Godot projects:');
    projects.forEach((p, idx) => {
      console.log(`  [${idx + 1}] ${p.name} (${p.path})`);
    });
    console.log(`  [${projects.length + 1}] Enter a custom path...`);

    const answer = await askQuestion(`Select project (1-${projects.length + 1}): `);
    const selection = parseInt(answer, 10);
    if (selection >= 1 && selection <= projects.length) {
      selectedProject = projects[selection - 1].path;
    } else {
      selectedProject = await askQuestion('Enter absolute path to your Godot project: ');
    }
  } else {
    selectedProject = await askQuestion('Enter absolute path to your Godot project: ');
  }

  if (!selectedProject || !existsSync(selectedProject)) {
    console.error(`Error: Project path "${selectedProject}" does not exist.`);
    process.exit(1);
  }
  selectedProject = resolve(selectedProject).replace(/\\/g, '/');

  // Copy Godot addon files automatically
  console.log(`\nCopying Gesso Godot addon files to project at: ${selectedProject}...`);
  try {
    const addonSrc = join(root, 'dist', 'scripts', 'gesso_editor_addon');
    const autoloadSrc = join(root, 'dist', 'scripts', 'gesso_runtime_autoload.gd');
    const addonDest = join(selectedProject, 'addons', 'godot_mcp');
    const autoloadDest = join(addonDest, 'runtime', 'gesso_runtime.gd');

    // Ensure target runtime directory exists
    mkdirSync(join(addonDest, 'runtime'), { recursive: true });

    // Copy editor plugin and runtime script
    cpSync(addonSrc, addonDest, { recursive: true, force: true });
    cpSync(autoloadSrc, autoloadDest, { force: true });

    console.log('✅ Gesso Godot addon successfully installed/updated.');
  } catch (err) {
    console.error(`⚠️ Warning: Failed to automatically copy Godot addon files: ${err.message}`);
    console.log('You may need to manually copy "dist/scripts/gesso_editor_addon" to your "addons/godot_mcp" folder.');
  }

  // 2. Resolve Godot Console Executable Path
  let godotPath = defaultGodotPath;
  if (!godotPath || !existsSync(godotPath)) {
    if (godotPath) {
      console.log(`\nDefault Godot path not found at: ${godotPath}`);
    }
    godotPath = await askQuestion('Enter absolute path to Godot 4 console executable: ');
  } else {
    const confirmGodot = await askQuestion(`Use Godot executable at ${godotPath}? (y/n, default: y): `);
    if (confirmGodot.toLowerCase() === 'n') {
      godotPath = await askQuestion('Enter absolute path to Godot 4 console executable: ');
    }
  }
  godotPath = resolve(godotPath).replace(/\\/g, '/');

  const baseEnv = {
    GODOT_MCP_PROJECT_ROOT: selectedProject,
    GODOT_MCP_GODOT_PATH: godotPath,
    GODOT_MCP_LOG_LEVEL: 'error',
    GODOT_MCP_PORT: '6505',
  };

  // Auto-detect development mode (local repository clone)
  const isDev = existsSync(join(root, 'tsconfig.json'));
  const { serverCmd, serverArgs, routerCmd, routerArgs } = resolveLaunchCommands({
    isDev,
    scriptDir: __dirname,
    distIndex,
    distRouter,
  });

  if (isDev) {
    console.log('Detected local development workspace. Using direct node paths.');
  } else if (isNpxTempPath(__dirname)) {
    console.log('Detected temporary npx execution. Using npx execution commands.');
  } else {
    console.log('Detected stable package installation. Using direct node paths.');
  }

  // 3. Selection of Agents
  console.log('\nSelect the coding agents you want to configure:');
  console.log('  [1] Claude Desktop (Global config)');
  console.log('  [2] Cursor (Project level .cursor/mcp.json)');
  console.log('  [3] Windsurf (Global config)');
  console.log('  [4] Cline / Roo Cline (Global VS Code config)');
  console.log('  [5] Continue (Global VS Code config)');
  console.log('  [6] Configure ALL');
  console.log('  [7] Exit');

  const agentChoice = await askQuestion('\nChoice (1-7): ');

  if (agentChoice === '7') {
    console.log('Exiting setup wizard.');
    process.exit(0);
  }

  const configureAll = agentChoice === '6';

  const userHome = homedir();
  const isWin = platform() === 'win32';

  // --- 1. Claude Desktop ---
  if (agentChoice === '1' || configureAll) {
    const claudePath = isWin
      ? join(process.env.APPDATA || '', 'Claude', 'claude_desktop_config.json')
      : join(userHome, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');

    const claudeConfig = {
      'g-mcp-server': {
        command: serverCmd,
        args: serverArgs,
        env: baseEnv,
      },
    };
    mergeJsonConfig(claudePath, 'g-mcp-server', claudeConfig);
  }

  // --- 2. Cursor ---
  if (agentChoice === '2' || configureAll) {
    // For Cursor, we create the local project config folder inside the selected Godot project
    const cursorPath = join(selectedProject, '.cursor', 'mcp.json');
    
    // Build router setup since Cursor has a ~40-tool limit. Keep one direct
    // group for convenience; use the router for everything else.
    const cursorConfig = {
      'g-mcp-router': {
        command: routerCmd,
        args: routerArgs,
        cwd: selectedProject,
        env: baseEnv,
      },
      'g-mcp-workspace': {
        command: serverCmd,
        args: serverArgs,
        cwd: selectedProject,
        env: {
          ...baseEnv,
          GODOT_MCP_TOOL_GROUP: 'workspace',
          GODOT_MCP_CTRL_CLIENT: '1',
        },
      },
    };

    mergeJsonConfig(cursorPath, 'g-mcp-router', cursorConfig);
    console.log(`💡 Tip: Created .cursor/mcp.json directly inside your Godot project! Open the Godot project folder in Cursor, and Gesso tools will be automatically loaded.`);
  }

  // --- 3. Windsurf ---
  if (agentChoice === '3' || configureAll) {
    const windsurfPath = isWin
      ? join(userHome, '.codeium', 'windsurf', 'mcp_config.json')
      : join(userHome, '.codeium', 'windsurf', 'mcp_config.json');

    // Windsurf can use monolithic g-mcp-server
    const windsurfConfig = {
      'g-mcp-server': {
        command: serverCmd,
        args: serverArgs,
        env: baseEnv,
      },
    };
    mergeJsonConfig(windsurfPath, 'g-mcp-server', windsurfConfig);
  }

  // --- 4. Cline / Roo Cline ---
  if (agentChoice === '4' || configureAll) {
    const clinePath = join(userHome, '.cline', 'data', 'settings', 'cline_mcp_settings.json');

    const clineConfig = {
      'g-mcp-server': {
        command: serverCmd,
        args: serverArgs,
        env: baseEnv,
      },
    };
    mergeJsonConfig(clinePath, 'g-mcp-server', clineConfig);
  }

  // --- 5. Continue ---
  if (agentChoice === '5' || configureAll) {
    const continuePath = join(userHome, '.continue', 'mcpServers', 'g-mcp-server.yaml');
    writeContinueMcpConfig(continuePath, serverCmd, serverArgs, baseEnv);
  }

  console.log('\n🎉 Configuration setup completed!');
  console.log('Note: If you made changes to the Gesso TypeScript files, ensure you build the project first:');
  console.log('  npm run build\n');
}

const isMainModule =
  process.argv[1] &&
  sameScriptPath(process.argv[1], fileURLToPath(import.meta.url));

if (isMainModule) {
  main().catch((err) => {
    console.error('Error during setup:', err);
  });
}
