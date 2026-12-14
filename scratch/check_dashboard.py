with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    text = f.read()

lines = text.splitlines()

print("=== SEARCHING FOR DashboardPage IN APP.TSX ===")
for i, line in enumerate(lines):
    if 'function DashboardPage' in line or 'const DashboardPage' in line:
        print(f"Line {i+1:5d}: {line.strip()[:100]}")
        # print 50 lines of DashboardPage
        for j in range(i, min(len(lines), i+80)):
            print(f"{j+1:5d}: {lines[j]}")
        break
