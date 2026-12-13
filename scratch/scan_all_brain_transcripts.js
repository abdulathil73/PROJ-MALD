import fs from 'fs';
import path from 'path';

const brainDir = 'C:\\Users\\User\\.gemini\\antigravity\\brain';

const customersFound = new Map();
const suppliersFound = new Map();

function scanFile(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    
    // Match customer objects
    const cMatches = content.match(/\{[^{}]*"name"\s*:\s*"([^"]+)"[^{}]*"phone"[^{}]*\}/g);
    if (cMatches) {
      cMatches.forEach(m => {
        try {
          const cleaned = m.replace(/[\x00-\x1F\x7F-\x9F]/g, " ");
          const parsed = JSON.parse(cleaned);
          if (parsed && parsed.name && !parsed.name.includes('Spice') && !parsed.name.includes('Produce') && !parsed.name.includes('Maldives Imports')) {
            if (parsed.creditLimitDays !== undefined || parsed.creditLimitAmount !== undefined || parsed.id?.startsWith('c_')) {
              customersFound.set(parsed.name, parsed);
            } else {
              suppliersFound.set(parsed.name, parsed);
            }
          }
        } catch(e) {}
      });
    }

    // Match raw company names
    const regex = /"name"\s*:\s*"([A-Z0-9\s\(\)\-\.\,\/]{3,60})"/g;
    let match;
    while ((match = regex.exec(content)) !== null) {
      const name = match[1];
      if (name.includes('PVT') || name.includes('LTD') || name.includes('INC') || name.includes('LLC') || name.includes('TRADERS') || name.includes('MALDIVES') || name.includes('STORE') || name.includes('SALES') || name.includes('HOTEL') || name.includes('SPICE') || name.includes('PRODUCERS') || name.includes('ESTATES')) {
        const snippet = content.substring(Math.max(0, match.index - 40), Math.min(content.length, match.index + 200)).replace(/[\x00-\x1F\x7F-\x9F]/g, " ");
        if (snippet.includes('phone') || snippet.includes('gstNo') || snippet.includes('address') || snippet.includes('customer') || snippet.includes('supplier')) {
          if (snippet.includes('customer') || snippet.includes('creditLimit')) {
            customersFound.set(name, { name, snippet });
          } else {
            suppliersFound.set(name, { name, snippet });
          }
        }
      }
    }
  } catch(e) {}
}

function scanBrain(dir) {
  const entries = fs.readdirSync(dir);
  for (const e of entries) {
    const full = path.join(dir, e);
    if (fs.statSync(full).isDirectory()) {
      const t1 = path.join(full, '.system_generated', 'logs', 'transcript.jsonl');
      const t2 = path.join(full, '.system_generated', 'logs', 'transcript_full.jsonl');
      if (fs.existsSync(t1)) scanFile(t1);
      if (fs.existsSync(t2)) scanFile(t2);
    }
  }
}

scanBrain(brainDir);

console.log("=== ALL CUSTOMERS FOUND IN BRAIN TRANSCRIPTS ===");
console.log(JSON.stringify(Array.from(customersFound.entries()), null, 2));

console.log("\n=== ALL SUPPLIERS FOUND IN BRAIN TRANSCRIPTS ===");
console.log(JSON.stringify(Array.from(suppliersFound.entries()), null, 2));
