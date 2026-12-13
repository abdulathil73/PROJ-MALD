import fs from 'fs';
import path from 'path';

const dirsToScan = [
  'C:\\Users\\User\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Local Storage\\leveldb',
  'C:\\Users\\User\\AppData\\Local\\Google\\Chrome\\User Data\\Profile 1\\Local Storage\\leveldb',
  'C:\\Users\\User\\AppData\\Local\\Microsoft\\Edge\\User Data\\Default\\Local Storage\\leveldb'
];

const foundKeys = new Set();
const foundLedgerItems = [];

dirsToScan.forEach(dir => {
  if (fs.existsSync(dir)) {
    try {
      const files = fs.readdirSync(dir);
      files.forEach(file => {
        if (file.endsWith('.ldb') || file.endsWith('.log')) {
          const fullPath = path.join(dir, file);
          try {
            const buf = fs.readFileSync(fullPath);
            const str = buf.toString('latin1');
            
            // Match any keys matching company_ or master_ or _customers or _suppliers or _ledgers
            const keyMatches = str.match(/_http:\/\/localhost:5173\s*([a-zA-Z0-9_\-]+)/g);
            if (keyMatches) {
              keyMatches.forEach(k => foundKeys.add(k));
            }

            // Match JSON objects containing name and address/phone/gst/ledger/group
            const matches = str.match(/\{[^{}]*"name"\s*:\s*"([^"]+)"[^{}]*\}/g);
            if (matches) {
              matches.forEach(m => {
                if (m.includes('address') || m.includes('phone') || m.includes('gstNo') || m.includes('group') || m.includes('debtor') || m.includes('creditor')) {
                  try {
                    const cleaned = m.replace(/[\x00-\x1F\x7F-\x9F]/g, " ");
                    const parsed = JSON.parse(cleaned);
                    if (parsed && parsed.name && !foundLedgerItems.some(x => x.name === parsed.name)) {
                      foundLedgerItems.push(parsed);
                    }
                  } catch(e) {}
                }
              });
            }
          } catch(e) {}
        }
      });
    } catch(e) {}
  }
});

console.log("=== ALL DETECTED LOCALSTORAGE KEYS IN BROWSERS ===");
Array.from(foundKeys).sort().forEach(k => console.log(k));

console.log("\n=== ALL DETECTED LEDGERS / PARTIES IN BROWSERS ===");
console.log(JSON.stringify(foundLedgerItems, null, 2));
