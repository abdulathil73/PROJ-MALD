import re

with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    text = f.read()

matches = re.findall(r'DEFAULT_[A-Z_]+', text)
print("DEFAULT CONSTANTS IN APP.TSX:")
print(set(matches))
