import re

with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    app_text = f.read()

lines = app_text.splitlines()

print("=== ALL .id LOCATIONS IN APP.TSX ===")
for i, line in enumerate(lines):
    # Match any word followed by .id
    matches = re.findall(r'(\b[a-zA-Z0-9_$]+\b)\.id\b', line)
    for m in matches:
        # Check if line has optional chaining ?.id or check if m is checked
        if not re.search(r'\b' + re.escape(m) + r'\?\.\s*id\b', line):
            print(f"Line {i+1:5d}: {m}.id  --> {line.strip()}")
