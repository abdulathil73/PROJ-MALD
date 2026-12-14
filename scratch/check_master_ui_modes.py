import re

with open('src/app/MasterConsoleView.tsx', 'r', encoding='utf-8') as f:
    text = f.read()

lines = text.splitlines()

print("=== SEARCHING FOR UI MODES IN MasterConsoleView.tsx ===")
for i, line in enumerate(lines):
    if any(k in line for k in ['UiMode', 'ui_mode', 'UI 2', 'UI_2', 'UI_5', 'itemsUiMode', 'categoriesUiMode', 'packingUiMode', 'godownUiMode', 'accountsUiMode', 'usersUiMode']):
        print(f"Line {i+1:5d}: {line.strip()[:110]}")
