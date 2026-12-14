with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    lines = f.readlines()

dash_lines = lines[2549:3583]

print("=== CHECKING ALL DOT ACCESSES IN DashboardPage (lines 2550-3583) ===")
for i, line in enumerate(dash_lines):
    line_num = 2550 + i
    # Find patterns where an item in an array or map might be undefined
    # e.g. .slice(0, 6) on undefined
    if '.slice(' in line and '?.' not in line:
        print(f"Line {line_num:5d}: UNPROTECTED .slice  --> {line.strip()[:100]}")
    if '.id' in line and '?.' not in line:
        print(f"Line {line_num:5d}: UNPROTECTED .id     --> {line.strip()[:100]}")
    if '.split(' in line and '?.' not in line:
        print(f"Line {line_num:5d}: UNPROTECTED .split  --> {line.strip()[:100]}")
