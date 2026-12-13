import re

with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    text = f.read()

lines = text.splitlines()

# Search for useEffect or fetch blocks
print("=== DATA FETCHING & LOCALSTORAGE SYNC IN APP.TSX ===")
for i, line in enumerate(lines):
    if 'fetch(' in line or 'localStorage' in line:
        print(f"Line {i+1:5d}: {line.strip()[:120]}")
