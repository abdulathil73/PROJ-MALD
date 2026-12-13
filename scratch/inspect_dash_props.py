with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    lines = f.readlines()

dash_lines = lines[2225:2580] # lines 2226 to 2580

print("=== INSPECTING ALL PROPERTY ACCESSES IN DashboardPage (2226-2580) ===")
for i, line in enumerate(dash_lines):
    line_num = 2226 + i
    # match any word.word
    import re
    matches = re.findall(r'([a-zA-Z0-9_$]+)\.([a-zA-Z0-9_$]+)', line)
    for obj, prop in matches:
        if prop in ['id', 'name', 'length', 'slice', 'reduce', 'filter', 'map', 'forEach', 'godowns', 'items', 'godownStocks', 'stock']:
            print(f"Line {line_num:5d}: {obj}.{prop}  -->  {line.strip()[:100]}")
