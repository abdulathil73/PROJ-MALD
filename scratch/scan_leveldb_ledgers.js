import fs from 'fs';
import path from 'path';

const leveldbDir = 'C:\\Users\\User\\AppData\\Local\\Google\\Chrome\\User Data\\Profile 1\\Local Storage\\leveldb';

const allLedgers = new Set();
const ledgerObjects = [];

try {
  const files = fs.readdirSync(leveldbDir);
  for (const file of files) {
    if (file.endsWith('.ldb') || file.endsWith('.log')) {
      const fullPath = path.join(leveldbDir, file);
      try {
        const buf = fs.readFileSync(fullPath);
        const str = buf.toString('latin1');
        
        // Scan for master_ledgers key in localStorage dumps
        let idx = 0;
        while ((idx = str.indexOf('master_ledgers', idx)) !== -1) {
          const snippet = str.substring(Math.max(0, idx - 50), Math.min(str.length, idx + 1000));
          console.log(`\n=== FOUND master_ledgers IN ${file} AT POS ${idx} ===`);
          console.log(snippet.replace(/[\x00-\x1F\x7F-\x9F]/g, " "));
          idx += 14;
        }

        // Scan for objects containing "group" or "groupName" or "Sundry Debtors" or "Sundry Creditors"
        const ledgerMatches = str.match(/\{[^{}]*"name"\s*:\s*"([^"]+)"[^{}]*"(group|groupName)"\s*:\s*"([^"]+)"[^{}]*\}/g);
        if (ledgerMatches) {
          ledgerMatches.forEach(m => {
            try {
              const cleaned = m.replace(/[\x00-\x1F\x7F-\x9F]/g, " ");
              const p = JSON.parse(cleaned);
              if (p && p.name) {
                ledgerObjects.push({ file, ledger: p });
              }
            } catch(e) {}
          });
        }
      } catch(e) {}
    }
  }
} catch(e) {}

console.log("\n=== ALL PARSED LEDGER OBJECTS FROM MASTER CONSOLE ===");
console.log(JSON.stringify(ledgerObjects, null, 2));
