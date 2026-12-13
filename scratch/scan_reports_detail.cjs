const fs = require('fs');
const content = fs.readFileSync('./src/app/App.tsx', 'utf-8');
const lines = content.split('\n');

lines.forEach((line, idx) => {
  if (line.includes('activeReportTab') || line.includes('reports-') || line.includes('ReportsView') || line.includes('Financial Reports')) {
    console.log(`L${idx + 1}: ${line.trim()}`);
  }
});
