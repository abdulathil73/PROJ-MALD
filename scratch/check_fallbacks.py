with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    text = f.read()

lines = text.splitlines()

for i, line in enumerate(lines):
    if 'trading_app_' in line or 'DEFAULT_INITIAL' in line:
        print(f"Line {i+1:5d}: {line.strip()[:100]}")
