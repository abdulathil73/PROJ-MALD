import re

with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    text = f.read()

lines = text.splitlines()

print("=== SEARCHING FOR COMPANY HEADER DROPDOWN IN APP.TSX ===")
for i, line in enumerate(lines):
    if 'activeCompany' in line and ('name' in line or 'code' in line or 'Select' in line or 'option' in line or 'button' in line):
        print(f"Line {i+1:5d}: {line.strip()[:100]}")
