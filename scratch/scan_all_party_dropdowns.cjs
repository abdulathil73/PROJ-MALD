const fs = require('fs');

function checkFile(filepath) {
  const appContent = fs.readFileSync(filepath, 'utf8');
  const lines = appContent.split('\n');
  lines.forEach((line, idx) => {
    if (line.includes('show') && line.includes('Suggestions') && line.includes('{')) {
      console.log(`${filepath} - Line ${idx + 1}: ${line.trim()}`);
    }
  });
}

checkFile('src/app/App.tsx');
checkFile('src/app/MasterConsoleView.tsx');
