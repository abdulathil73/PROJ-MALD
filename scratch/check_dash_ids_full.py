with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    lines = f.readlines()

print("=== ALL .id ACCESSES IN DashboardPage (lines 2226 to 3583) ===")
for i in range(2225, 3583):
    if '.id' in lines[i]:
        print(f"Line {i+1:5d}: {lines[i].strip()}")
