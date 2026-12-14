import re

with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    text = f.read()

lines = text.splitlines()

print("=== SEARCHING FOR PRECONFIGURED_COMPANIES AND activeCompanyId ===")
for i, line in enumerate(lines):
    if 'PRECONFIGURED_COMPANIES' in line or 'activeCompany' in line:
        print(f"Line {i+1:5d}: {line.strip()[:100]}")
