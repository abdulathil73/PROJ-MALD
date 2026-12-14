import re

with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    text = f.read()

# Replace p.id === with p && p.id === in find/filter
text = re.sub(r'(\b\w+)\.find\(\s*([a-zA-Z0-9_$]+)\s*=>\s*\2\.id\b', r'\1.find(\2 => \2 && \2.id', text)
text = re.sub(r'(\b\w+)\.filter\(\s*([a-zA-Z0-9_$]+)\s*=>\s*\2\.id\b', r'\1.filter(\2 => \2 && \2.id', text)

with open('src/app/App.tsx', 'w', encoding='utf-8') as f:
    f.write(text)

print("SUCCESS: Added null-checks to find & filter in App.tsx!")
