with open('src/app/MasterConsoleView.tsx', 'r', encoding='utf-8') as f:
    content = f.read()

# 1. Update masterUiMode state initialization to default to "standard"
old_state = """  const [masterUiMode, setMasterUiMode] = useState<"ui_5" | "ui_4" | "ui_3" | "ui_2" | "standard">(() => {
    const saved = localStorage.getItem("master_ui_mode") || localStorage.getItem("master_items_ui_mode");
    if (saved === "ui_4" || saved === "ui_3" || saved === "ui_2" || saved === "standard" || saved === "ui_1") {
      return saved as any;
    }
    return "ui_5";
  });
  const itemsUiMode = masterUiMode;
  const setItemsUiMode = (val: "ui_5" | "ui_4" | "ui_3" | "ui_2" | "standard") => {
    setMasterUiMode(val);
    localStorage.setItem("master_ui_mode", val);
  };"""

new_state = """  const [masterUiMode, setMasterUiMode] = useState<"ui_5" | "ui_4" | "ui_3" | "ui_2" | "standard">("standard");
  const itemsUiMode = "standard";
  const setItemsUiMode = (val: "ui_5" | "ui_4" | "ui_3" | "ui_2" | "standard") => {
    setMasterUiMode("standard");
    localStorage.setItem("master_ui_mode", "standard");
  };"""

if old_state in content:
    content = content.replace(old_state, new_state, 1)

# 2. Hide the UI mode switcher header bar
old_switcher = """          {/* PERMANENTLY FIXED 5-BUTTON UI MODE SWITCHER */}
          {true && ("""

new_switcher = """          {/* PERMANENTLY FIXED 5-BUTTON UI MODE SWITCHER */}
          {false && ("""

if old_switcher in content:
    content = content.replace(old_switcher, new_switcher, 1)

# 3. Add useEffect to force standard UI mode on mount
old_use_effect = """  useEffect(() => {
    setGroups(getStoredScoped("master_groups", initialGroups));"""

new_use_effect = """  useEffect(() => {
    localStorage.setItem("master_ui_mode", "standard");
    localStorage.setItem("master_items_ui_mode", "standard");
    setGroups(getStoredScoped("master_groups", initialGroups));"""

if old_use_effect in content:
    content = content.replace(old_use_effect, new_use_effect, 1)

with open('src/app/MasterConsoleView.tsx', 'w', encoding='utf-8') as f:
    f.write(content)

print("SUCCESS: Set MasterConsoleView to standard UI mode only!")
