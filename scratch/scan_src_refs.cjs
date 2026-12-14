const fs = require('fs');
const path = require('path');

function searchDir(dir) {
  const files = fs.readdirSync(dir);
  for (const f of files) {
    const fullPath = path.join(dir, f);
    const stat = fs.statSync(fullPath);
    if (stat.isDirectory()) {
      searchDir(fullPath);
    } else if (f.endsWith('.tsx') || f.endsWith('.ts')) {
      const content = fs.readFileSync(fullPath, 'utf8');
      const lines = content.split('\n');
      lines.forEach((l, idx) => {
        if (l.includes('productSearchRef') || l.includes('partnerInputRef') || l.includes('dateInputRef')) {
          console.log(`${f}:${idx + 1}: ${l.trim().substring(0, 100)}`);
        }
      });
    }
  }
}

searchDir(path.join(__dirname, '../src'));
