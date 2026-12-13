import re

with open('src/app/App.tsx', encoding='utf-8') as f:
    text = f.read()

# Find navigation structure / items
pages = sorted(set(re.findall(r'setPage\("([^"]+)"\)', text)))
print("--- PAGES ---")
for p in pages:
    print(p)

print("\n--- NAV LABELS ---")
nav_items = re.findall(r'label:\s*"([^"]+)"', text)
for n in sorted(set(nav_items)):
    print(n)
