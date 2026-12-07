const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const os = require('os');
const { exec } = require('child_process');

// ============================================================================
// CONFIGURATION
// ============================================================================
const CONFIG = {
  // Paste your Discord Incoming Webhook URL below:
  webhookUrl: 'YOUR_DISCORD_WEBHOOK_URL_HERE',

  // Multi-path array of decoy honey-token files to monitor
  targetFiles: [
    path.join(__dirname, 'traps', 'honey_tokens.json'),
    path.join(__dirname, 'traps', 'aws_prod_keys.csv'),
  ],

  // 100ms cushion to avoid Windows Win32 file-handle sharing violations
  lockDelayMs: 100,

  // Cooldown (ms) to deduplicate rapid burst events from Windows ReadDirectoryChangesW
  debounceMs: 1200,
};

// State caches
const baselineHashes = new Map();
const backupContents = new Map();
const eventCooldowns = new Map();

// ============================================================================
// CRYPTOGRAPHIC INTEGRITY & BASELINE INITIALIZATION
// ============================================================================
function computeFileHash(filePath) {
  const fileBuffer = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(fileBuffer).digest('hex');
}

function initializeBaselines() {
  console.log('\n==============================================================');
  console.log('  HONEY-TOKEN HIDS DAEMON | WINDOWS 11 DECEPTION ENGINE');
  console.log('==============================================================');

  for (const filePath of CONFIG.targetFiles) {
    if (!fs.existsSync(filePath)) {
      console.error(`[ERROR] Missing honey-token file: ${filePath}`);
      process.exit(1);
    }

    const content = fs.readFileSync(filePath, 'utf8');
    const hash = computeFileHash(filePath);

    baselineHashes.set(filePath, hash);
    backupContents.set(filePath, content);

    console.log(`[ARMED] ${path.basename(filePath)}`);
    console.log(`        Path:   ${filePath}`);
    console.log(`        SHA256: ${hash}`);
  }
  console.log('--------------------------------------------------------------');
  console.log('[STATUS] Watching filesystem for unauthorized interactions...\n');
}

// ============================================================================
// WINDOWS PROCESS FORENSICS (PHASE 3 FEATURE)
// ============================================================================
function getSuspectWindowsProcess() {
  return new Promise((resolve) => {
    // Queries active Windows processes likely used by an attacker/user to read/open files
    const psCmd = `powershell -NoProfile -Command "Get-Process | Where-Object { $_.ProcessName -match 'powershell|pwsh|cmd|notepad|code|explorer|python|curl|type' } | Sort-Object StartTime -Descending -ErrorAction SilentlyContinue | Select-Object -First 3 ProcessName, Id | ConvertTo-Json -Compress"`;

    exec(psCmd, { timeout: 1500 }, (err, stdout) => {
      if (err || !stdout.trim()) {
        return resolve('Unknown / System Handle');
      }
      try {
        const parsed = JSON.parse(stdout.trim());
        const list = Array.isArray(parsed) ? parsed : [parsed];
        const formatted = list
          .map((p) => `${p.ProcessName}.exe (PID: ${p.Id})`)
          .join(', ');
        resolve(formatted || 'explorer.exe / shell');
      } catch {
        resolve('powershell.exe / shell');
      }
    });
  });
}

// ============================================================================
// DISCORD SOC WEBHOOK PIPELINE
// ============================================================================
async function sendDiscordAlert({
  severityColor,
  interactionType,
  filePath,
  oldHash,
  newHash,
  suspectProcesses,
  notes,
}) {
  const timestamp = new Date().toISOString();
  const hostname = os.hostname();
  const username = os.userInfo().username;

  const payload = {
    username: 'HIDS Deception Sentinel',
    embeds: [
      {
        title: '🚨 SECURITY ALERT: Honey-Token File Accessed!',
        description: `Unauthorized interaction detected on host **${hostname}** (\`${username}\`).`,
        color: severityColor, // Red (15158332) for tampering/deletion, Orange (15105570) for read/access
        fields: [
          {
            name: 'Event Classification',
            value: `**${interactionType}**`,
            inline: true,
          },
          {
            name: 'Execution Timestamp (UTC)',
            value: `\`${timestamp}\``,
            inline: true,
          },
          {
            name: 'Compromised Honey-Token',
            value: `\`${filePath}\``,
            inline: false,
          },
          {
            name: 'Active Suspect Processes',
            value: `\`${suspectProcesses}\``,
            inline: false,
          },
          {
            name: 'Integrity Verification (SHA-256)',
            value: `**Baseline:** \`${oldHash.substring(0, 20)}...\`\n**Current:**  \`${newHash}\``,
            inline: false,
          },
          {
            name: 'Forensic Assessment',
            value: notes,
            inline: false,
          },
        ],
        footer: {
          text: 'Automated Host-Based Intrusion Detection System (Node.js)',
        },
        timestamp,
      },
    ],
  };

  if (!CONFIG.webhookUrl || CONFIG.webhookUrl.includes('YOUR_DISCORD_WEBHOOK')) {
    console.warn('[WARN] Discord Webhook URL not configured. Skipping network push.');
    return;
  }

  try {
    const response = await fetch(CONFIG.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (response.ok) {
      console.log(`[SOC PUSH] Alert successfully delivered to Discord (HTTP ${response.status}).\n`);
    } else {
      console.error(`[SOC ERROR] Discord returned HTTP ${response.status}: ${await response.text()}`);
    }
  } catch (networkErr) {
    console.error(`[SOC ERROR] Failed to reach Discord webhook: ${networkErr.message}`);
  }
}

// ============================================================================
// REAL-TIME EVENT HANDLER & INTEGRITY VALIDATION
// ============================================================================
function handleFileEvent(eventType, filePath) {
  const now = Date.now();
  const lastTriggered = eventCooldowns.get(filePath) || 0;

  // Prevent duplicate alerts for a single open/save action
  if (now - lastTriggered < CONFIG.debounceMs) return;
  eventCooldowns.set(filePath, now);

  // 100ms timeout cushion to let Windows release file locks before hashing
  setTimeout(async () => {
    const baselineHash = baselineHashes.get(filePath);
    const suspectProcesses = await getSuspectWindowsProcess();
    const localTime = new Date().toLocaleTimeString();

    // CASE 1: File Deletion or Renaming Attack (Self-Healing Recovery)
    if (!fs.existsSync(filePath)) {
      console.log(`\x1b[31m[CRITICAL - ${localTime}] DELETION / EVASION ATTEMPT DETECTED!\x1b[0m`);
      console.log(`  -> Target: ${filePath}`);
      console.log(`  -> Action: Restoring decoy file from memory backup...`);

      fs.writeFileSync(filePath, backupContents.get(filePath), 'utf8');

      await sendDiscordAlert({
        severityColor: 15158332, // Red
        interactionType: 'FILE DELETION / TAMPERING (AUTO-RESTORED)',
        filePath,
        oldHash: baselineHash,
        newHash: 'FILE_DELETED (Restored to Baseline)',
        suspectProcesses,
        notes: 'Adversary attempted to delete or rename the honey-token. File was automatically regenerated.',
      });
      return;
    }

    // Read current file state safely
    let currentHash;
    try {
      currentHash = computeFileHash(filePath);
    } catch (readErr) {
      console.warn(`[LOCK RETRY] File temporarily locked (${readErr.code}), retrying...`);
      return;
    }

    // CASE 2: Hash Mismatch -> Active Data Tampering / Modification
    if (currentHash !== baselineHash) {
      console.log(`\x1b[31m[ALERT - ${localTime}] HONEY-TOKEN MODIFIED (DATA TAMPERING)!\x1b[0m`);
      console.log(`  -> Target:    ${filePath}`);
      console.log(`  -> Old Hash:  ${baselineHash}`);
      console.log(`  -> New Hash:  ${currentHash}`);
      console.log(`  -> Processes: ${suspectProcesses}`);

      // Update baseline to track subsequent modifications
      baselineHashes.set(filePath, currentHash);
      backupContents.set(filePath, fs.readFileSync(filePath, 'utf8'));

      await sendDiscordAlert({
        severityColor: 15158332, // Red
        interactionType: 'UNAUTHORIZED MODIFICATION (WRITE)',
        filePath,
        oldHash: baselineHash,
        newHash: `${currentHash.substring(0, 20)}... (MISMATCH)`,
        suspectProcesses,
        notes: 'SHA-256 hash mismatch! File contents were altered or corrupted.',
      });
    } else {
      // CASE 3: Hash Matches -> File Read / Metadata Touch / Exfiltration Attempt
      console.log(`\x1b[33m[ALERT - ${localTime}] HONEY-TOKEN ACCESSED (READ / INSPECTION)!\x1b[0m`);
      console.log(`  -> Target:    ${filePath}`);
      console.log(`  -> Integrity: Verified Intact (SHA-256 Match)`);
      console.log(`  -> Processes: ${suspectProcesses}`);

      await sendDiscordAlert({
        severityColor: 15105570, // Orange
        interactionType: 'UNAUTHORIZED ACCESS / READ ATTEMPT',
        filePath,
        oldHash: baselineHash,
        newHash: `${currentHash.substring(0, 20)}... (INTACT)`,
        suspectProcesses,
        notes: 'Cryptographic hash matches baseline. Indicates credential harvesting or reconnaissance.',
      });
    }
  }, CONFIG.lockDelayMs);
}

// ============================================================================
// START WATCHERS (HYBRID WIN32 + STAT POLLING FOR WINDOWS 11)
// ============================================================================
initializeBaselines();

for (const filePath of CONFIG.targetFiles) {
  // 1. Instant Win32 kernel watcher for writes, renames, and deletions
  fs.watch(filePath, (eventType) => {
    handleFileEvent(eventType, filePath);
  });

  // 2. Fast 250ms stat watcher to catch NTFS LastAccessTime updates on reads
  fs.watchFile(filePath, { interval: 250 }, (curr, prev) => {
    if (curr.atimeMs !== prev.atimeMs || curr.mtimeMs !== prev.mtimeMs) {
      handleFileEvent('access', filePath);
    }
  });
}