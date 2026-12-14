import re

with open('src/app/MasterConsoleView.tsx', 'r', encoding='utf-8') as f:
    text = f.read()

lines = text.splitlines()

print("=== ALL RENDER CHECKS FOR UI_5 / UI_4 / UI_3 / UI_2 IN MasterConsoleView.tsx ===")
for i, line in enumerate(lines):
    if any(k in line for k in ['itemsUiMode', 'masterUiMode', 'ui_5', 'ui_4', 'ui_3', 'ui_2']):
        print(f"Line {i+1:5d}: {line.strip()[:110]}")
