with open("src/app/MasterConsoleView.tsx", "r", encoding="utf-8") as f:
    text = f.read()

import re
matches = [m.start() for m in re.finditer(r'effectiveSubPage === ["\']master-inventory-items["\']', text)]
for idx in matches:
    line_no = text[:idx].count('\n') + 1
    print("Match at line:", line_no)
