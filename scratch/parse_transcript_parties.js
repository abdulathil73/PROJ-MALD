import fs from 'fs';
import readline from 'readline';

const transcriptPath = 'C:\\Users\\User\\.gemini\\antigravity\\brain\\bdda0037-ab9e-4536-96c8-1e21ff3cd260\\.system_generated\\logs\\transcript_full.jsonl';

const foundNames = new Set();

const rl = readline.createInterface({
  input: fs.createReadStream(transcriptPath),
  crlfDelay: Infinity
});

rl.on('line', (line) => {
  const matches = line.match(/"(name|partner|debitAccount|creditAccount)"\s*:\s*"([^"]+)"/g);
  if (matches) {
    matches.forEach(m => {
      const parts = m.match(/"(name|partner|debitAccount|creditAccount)"\s*:\s*"([^"]+)"/);
      if (parts && parts[2]) {
        const val = parts[2];
        if (val.length > 2 && !val.includes('http') && !val.includes('react') && !val.includes('.tsx') && !val.includes('.ts') && !val.includes('.js') && !val.includes('task-') && !val.includes('000') && !val.includes('file:')) {
          foundNames.add(val);
        }
      }
    });
  }
});

rl.on('close', () => {
  console.log("=== ALL NAMES IN FULL TRANSCRIPT ===");
  Array.from(foundNames).sort().forEach(n => console.log(n));
});
