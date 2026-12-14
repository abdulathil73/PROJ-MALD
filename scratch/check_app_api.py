import re

with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    text = f.read()

urls = re.findall(r'https?://[^\s"\'\`]+|/api/[^\s"\'\`]+', text)
print("=== API ENDPOINTS REFERENCED IN APP.TSX ===")
for u in set(urls):
    if 'api' in u or '5000' in u or 'localhost' in u:
        print(u)
