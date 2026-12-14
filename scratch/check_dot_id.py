import re

with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    text = f.read()

lines = text.splitlines()

print("=== SEARCHING FOR .id ACCESSES IN APP.TSX ===")
for i, line in enumerate(lines):
    if '.id' in line:
        # Check context around line
        context = " ".join([lines[j].strip() for j in range(max(0, i-2), min(len(lines), i+3))])
        if 'dashboard' in context.lower() or 'page ===' in context or 'product' in context or 'entry' in context or 'customer' in context or 'supplier' in context or 'map(' in context or 'find(' in context or 'filter(' in context:
            print(f"Line {i+1:5d}: {line.strip()[:100]}")
