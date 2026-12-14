import fs from 'fs';
import path from 'path';

const allParties = new Set();
const allDetails = [];

function scanFile(filePath) {
  try {
    const buf = fs.readFileSync(filePath);
    const str = buf.toString('latin1');
    
    // Look for customer/supplier object strings or name fields
    const regex = /"name"\s*:\s*"([^"]{2,80})"/g;
    let match;
    while ((match = regex.exec(str)) !== null) {
      const name = match[1];
      if (
        name && 
        !name.includes('http') && 
        !name.includes('react') && 
        !name.includes('babel') && 
        !name.includes('vite') && 
        !name.includes('node_modules') &&
        !name.includes('Component') &&
        !name.includes('Modal') &&
        !name.includes('Icon') &&
        !name.includes('.tsx') &&
        !name.includes('.ts') &&
        !name.includes('.js') &&
        !name.includes('task-')
      ) {
        // Snippet check around match
        const snippet = str.substring(Math.max(0, match.index - 50), Math.min(str.length, match.index + 200)).replace(/[\x00-\x1F\x7F-\x9F]/g, " ");
        if (snippet.includes('phone') || snippet.includes('address') || snippet.includes('gstNo') || snippet.includes('creditLimit') || snippet.includes('customer') || snippet.includes('supplier') || snippet.includes('partner') || snippet.includes('LTD') || snippet.includes('PVT') || snippet.includes('INC') || snippet.includes('LLC') || snippet.includes('TRADERS') || snippet.includes('STORE')) {
          allParties.add(name);
          allDetails.push({ name, file: path.basename(filePath), snippet });
        }
      }
    }
  } catch(e) {}
}

function scanDir(dir) {
  try {
    const files = fs.readdirSync(dir);
    for (const f of files) {
      const fullPath = path.join(dir, f);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isDirectory()) {
          if (!f.includes('Windows') && !f.includes('Program Files') && !f.includes('node_modules') && !f.includes('.git')) {
            scanDir(fullPath);
          }
        } else if (f.endsWith('.ldb') || f.endsWith('.log') || f.endsWith('.localstorage') || f.endsWith('.json') || f.endsWith('.sqlite')) {
          scanFile(fullPath);
        }
      } catch(e) {}
    }
  } catch(e) {}
}

console.log("Starting exhaustive party search across AppData...");
scanDir('C:\\Users\\User\\AppData\\Local\\Google\\Chrome\\User Data');
scanDir('C:\\Users\\User\\AppData\\Local\\Microsoft\\Edge\\User Data');
scanDir('c:\\Users\\User\\Downloads\\Trading Company Website');

console.log("\n=== ALL DISCOVERED PARTY NAMES ===");
Array.from(allParties).sort().forEach(n => console.log("• " + n));

console.log("\n=== DETAILED SNIPPETS ===");
allDetails.forEach(d => {
  console.log(`\nName: ${d.name} (${d.file})`);
  console.log(d.snippet);
});
