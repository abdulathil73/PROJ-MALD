import sys

with open('src/app/MasterConsoleView.tsx', 'r', encoding='utf-8') as f:
    text = f.read()

lines = text.splitlines()

print("=== ALL GODOWN ACTIONS IN MasterConsoleView.tsx ===")
for i, line in enumerate(lines):
    if 'godown' in line.lower() and ('setgodowns' in line.lower() or 'master-godowns' in line.lower() or 'handleformsubmit' in line.lower() or 'handledeleterecord' in line.lower()):
        safe_line = line.strip().encode('ascii', 'replace').decode('ascii')
        print(f"Line {i+1:5d}: {safe_line[:110]}")
