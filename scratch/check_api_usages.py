import re

with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    text = f.read()

lines = text.splitlines()

for i, line in enumerate(lines):
    if '/api/' in line:
        print(f"--- Line {i+1} ---")
        for j in range(max(0, i-5), min(len(lines), i+6)):
            print(f"{j+1:5d}: {lines[j]}")
