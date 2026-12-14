with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    text = f.read()

lines = text.splitlines()

print("=== SEARCHING FOR sampleFallbacks AND result.length ===")
for i, line in enumerate(lines):
    if 'sampleFallbacks' in line or 'result.length' in line:
        print(f"Line {i+1:5d}: {line.strip()[:100]}")
