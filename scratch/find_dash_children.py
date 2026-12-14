with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    lines = f.readlines()

dash_rest = lines[2550:3583]

print("=== SUB-RENDER BLOCKS AND COMPONENTS IN DashboardPage (2550-3583) ===")
for i, line in enumerate(dash_rest):
    line_num = 2551 + i
    if '<' in line and (line.strip().startswith('<') or 'return (' in line):
        if any(w in line for w in ['Page', 'View', 'Table', 'Widget', 'Component', 'hud', 'Hud', 'Cockpit', 'Console', 'Panel', 'Card']):
            print(f"Line {line_num:5d}: {line.strip()[:100]}")
