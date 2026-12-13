import fs from 'fs';
import path from 'path';

const logFile = 'C:\\Users\\User\\AppData\\Local\\Google\\Chrome\\User Data\\Profile 1\\Local Storage\\leveldb\\000229.log';
const logFile2 = 'C:\\Users\\User\\AppData\\Local\\Google\\Chrome\\User Data\\Profile 1\\Local Storage\\leveldb\\000228.ldb';
const logFile3 = 'C:\\Users\\User\\AppData\\Local\\Google\\Chrome\\User Data\\Profile 1\\Local Storage\\leveldb\\000230.ldb';

const items = [];

[logFile, logFile2, logFile3].forEach(file => {
  if (fs.existsSync(file)) {
    const buf = fs.readFileSync(file);
    const str = buf.toString('latin1');
    let idx = 0;
    while ((idx = str.indexOf('"name":"', idx)) !== -1) {
      // Find start of JSON object '{' before idx
      const start = str.lastIndexOf('{', idx);
      const end = str.indexOf('}', idx);
      if (start !== -1 && end !== -1 && end > idx) {
        const snippet = str.substring(start, end + 1);
        try {
          // Clean non-printable characters except standard ascii
          const cleaned = snippet.replace(/[^\x20-\x7E]/g, '');
          const p = JSON.parse(cleaned);
          if (p && p.name && !items.some(x => x.name === p.name)) {
            items.push(p);
          }
        } catch(e) {
          // Manual key extraction
          const nMatch = snippet.match(/"name"\s*:\s*"([^"]+)"/);
          const cMatch = snippet.match(/"category"\s*:\s*"([^"]+)"/);
          const uMatch = snippet.match(/"unit"\s*:\s*"([^"]+)"/);
          const ptMatch = snippet.match(/"packingType"\s*:\s*"([^"]+)"/);
          const bpMatch = snippet.match(/"buyPrice"\s*:\s*([0-9\.]+)/);
          const spMatch = snippet.match(/"sellPrice"\s*:\s*([0-9\.]+)/);
          const p1Match = snippet.match(/"price1"\s*:\s*"([^"]+)"/);
          const p2Match = snippet.match(/"price2"\s*:\s*"([^"]+)"/);
          
          if (nMatch && nMatch[1]) {
            const name = nMatch[1];
            if (!items.some(x => x.name === name)) {
              items.push({
                name,
                category: cMatch ? cMatch[1] : "General",
                unit: uMatch ? uMatch[1] : "NOS",
                packingType: ptMatch ? ptMatch[1] : "",
                buyPrice: bpMatch ? parseFloat(bpMatch[1]) : (parseFloat(p1Match?.[1]) || 0),
                sellPrice: spMatch ? parseFloat(spMatch[1]) : (parseFloat(p2Match?.[1]) || 0),
                price1: p1Match ? p1Match[1] : "",
                price2: p2Match ? p2Match[1] : ""
              });
            }
          }
        }
      }
      idx += 8;
    }
  }
});

console.log("=== ALL PARSED USER PRODUCTS FROM LEVELDB ===");
console.log(JSON.stringify(items, null, 2));
