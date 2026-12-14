const fs = require('fs');
const path = require('path');

const appFile = path.join(__dirname, '../src/app/App.tsx');
const appContent = fs.readFileSync(appFile, 'utf8');
const lines = appContent.split('\n');

const matchLines = [4705, 4708, 4719, 4783, 4894, 4940, 5006, 5551, 6419, 6422, 6433, 6495, 6588, 6628, 6694, 6997];

matchLines.forEach(lineNo => {
  console.log(`\n--- Line ${lineNo} ---`);
  for (let i = Math.max(0, lineNo - 5); i < Math.min(lines.length, lineNo + 5); i++) {
    console.log(`${i + 1}: ${lines[i]}`);
  }
});
