const fs = require('fs');
const content = fs.readFileSync('./src/app/App.tsx', 'utf8');
const lines = content.split('\n');

lines.forEach((line, i) => {
  if (line.includes('reports-pnl') || line.includes('reports-bs') || line.includes('reports-trial') || line.includes('reports-ledger') || line.includes('reports-daybook')) {
    console.log(`${i+1}: ${line.substring(0, 120)}`);
  }
});
