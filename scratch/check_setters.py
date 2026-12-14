import re

with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    app_text = f.read()

with open('src/app/MasterConsoleView.tsx', 'r', encoding='utf-8') as f:
    master_text = f.read()

print("=== APP.TSX API CALLS & LOCALSTORAGE SETTERS ===")
for line in app_text.splitlines():
    if ('fetch(' in line or 'localStorage.setItem(' in line) and any(k in line for k in ['product', 'entry', 'voucher', 'customer', 'supplier', 'spoilage']):
        print(line.strip()[:120])

print("\n=== MASTERCONSOLEVIEW.TSX API CALLS & LOCALSTORAGE SETTERS ===")
for line in master_text.splitlines():
    if ('fetch(' in line or 'localStorage.setItem(' in line) and any(k in line for k in ['product', 'entry', 'voucher', 'customer', 'supplier', 'spoilage']):
        print(line.strip()[:120])
