const fs = require('fs');

const appContent = fs.readFileSync('src/app/App.tsx', 'utf8');
const lines = appContent.split('\n');

lines.forEach((line, idx) => {
  if (line.includes('Purchase Entry') || line.includes('Purchase Bill') || line.includes('purchase_entry') || line.includes('Purchase Return')) {
    console.log(`Line ${idx + 1}: ${line.trim()}`);
  }
});
