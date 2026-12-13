with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    lines = f.readlines()

for i, line in enumerate(lines):
    if 'function DashboardPage' in line:
        start = i
        for j in range(i+1, len(lines)):
            if lines[j].startswith('function ') or lines[j].startswith('const ') and 'Page' in lines[j]:
                print(f"DashboardPage spans lines {start+1} to {j}")
                break
        break
