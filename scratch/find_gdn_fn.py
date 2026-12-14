with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    lines = f.readlines()

for i, line in enumerate(lines):
    if 'getCompanyGodowns' in line:
        print(f"Line {i+1:5d}: {line.strip()}")
