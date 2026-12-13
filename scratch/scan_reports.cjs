const fs = require('fs');
const path = require('path');

function searchDir(dir) {
  const files = fs.readdirSync(dir);
  for (const f of files) {
    const full = path.join(dir, f);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      searchDir(full);
    } else if (f.endsWith('.tsx') || f.endsWith('.ts')) {
      const content = fs.readFileSync(full, 'utf-8');
      if (content.includes('reports-') || content.includes('Report') || content.includes('reportsOpen')) {
        console.log(`Match in ${full}`);
      }
    }
  }
}

searchDir('./src/app');
