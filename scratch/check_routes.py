import re

with open('server/index.ts', 'r', encoding='utf-8') as f:
    text = f.read()

matches = re.findall(r'app\.(get|post|put|delete)\(["\']([^"\']+)["\']', text)
print("=== EXPRESS SERVER ROUTES ===")
for method, route in set(matches):
    print(f"{method.upper():6s} {route}")
