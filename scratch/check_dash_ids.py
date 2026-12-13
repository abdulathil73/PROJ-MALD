with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    lines = f.readlines()

print("=== ALL .id ACCESSES IN DashboardPage (lines 2226 to 2600) ===")
for i in range(2225, min(len(lines), 2600)):
    if '.id' in lines[i]:
        print(f"Line {i+1:5d}: {lines[i].strip()}")
