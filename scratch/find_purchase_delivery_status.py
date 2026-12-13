with open("src/app/App.tsx", "r", encoding="utf-8") as f:
    lines = f.readlines()

for i in range(11700, 13600):
    if i < len(lines):
        line = lines[i]
        if 'deliverystatus' in line.lower() or 'delivered' in line.lower():
            print(f"{i+1}: {line.strip()[:100]}")
