with open("src/app/App.tsx", "r", encoding="utf-8") as f:
    lines = f.readlines()

for i, line in enumerate(lines):
    l = line.lower()
    if 'filteredentries' in l or 'filteredhistory' in l or 'historyentries' in l or 'isgrn' in l:
        print(f"{i+1}: {line.strip()[:110]}")
