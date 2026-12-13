with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    text = f.read()

lines = text.splitlines()

for i, line in enumerate(lines):
    if 'split("-")' in line or 'split(\'-\')' in line:
        print(f"Line {i+1:5d}: {line.strip()[:100]}")
