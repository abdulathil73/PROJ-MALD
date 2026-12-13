import re

with open('src/app/MasterConsoleView.tsx', 'r', encoding='utf-8') as f:
    master_text = f.read()

with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    app_text = f.read()

print("=== MASTERCONSOLEVIEW.TSX GODOWN KEYS & SETTERS ===")
for i, line in enumerate(master_text.splitlines()):
    if 'godown' in line.lower() and ('setitem' in line.lower() or 'removeitem' in line.lower() or 'localstorage' in line.lower() or 'setgodowns' in line.lower() or 'handleadd' in line.lower() or 'handledelete' in line.lower()):
        print(f"Line {i+1:5d}: {line.strip()[:110]}")

print("\n=== APP.TSX GODOWN KEYS & SETTERS ===")
for i, line in enumerate(app_text.splitlines()):
    if 'godown' in line.lower() and ('setitem' in line.lower() or 'removeitem' in line.lower() or 'localstorage' in line.lower() or 'godownspage' in line.lower() or 'logistics' in line.lower()):
        print(f"Line {i+1:5d}: {line.strip()[:110]}")
