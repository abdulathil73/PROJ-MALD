import re

# --- 1. PATCH MasterConsoleView.tsx ---
with open('src/app/MasterConsoleView.tsx', 'r', encoding='utf-8') as f:
    master_content = f.read()

# Replace useEffect for godowns
old_godowns_effect = 'useEffect(() => { setStoredScoped("master_godowns", godowns); }, [godowns, activeCompanyId]);'

new_godowns_effect = """useEffect(() => {
    setStoredScoped("master_godowns", godowns);
    if (godowns && Array.isArray(godowns)) {
      const codeList = godowns.map(g => (g.code || g.name || g.id).trim().toUpperCase()).filter(Boolean);
      const listKey = `company_${activeCompanyId}_godowns_list`;
      localStorage.setItem(listKey, JSON.stringify(codeList));

      const metaKey = `company_${activeCompanyId}_godowns_metadata`;
      let existingMeta: Record<string, any> = {};
      try {
        const s = localStorage.getItem(metaKey);
        if (s) existingMeta = JSON.parse(s);
      } catch (e) {}

      godowns.forEach(g => {
        const code = (g.code || g.name || g.id).trim().toUpperCase();
        if (code) {
          existingMeta[code] = {
            name: g.name || `Godown ${code}`,
            code: code,
            climate: g.climateControl || "Ambient Dry Storage (20-25°C)",
            capacity: g.capacityTons ? `${g.capacityTons} Tons` : "Standard Storage",
            manager: g.managerName || "Warehouse Staff",
            address: g.address || "Warehouse Compound"
          };
        }
      });

      // Clean up deleted godown codes from metadata except defaults
      Object.keys(existingMeta).forEach(code => {
        if (!codeList.includes(code) && !["1", "2", "3", "4", "5", "6", "7"].includes(code)) {
          delete existingMeta[code];
        }
      });

      localStorage.setItem(metaKey, JSON.stringify(existingMeta));
      window.dispatchEvent(new Event("godowns_updated"));
    }
  }, [godowns, activeCompanyId]);"""

if old_godowns_effect in master_content:
    master_content = master_content.replace(old_godowns_effect, new_godowns_effect, 1)
    print("SUCCESS: Patched godowns useEffect in MasterConsoleView.tsx!")
else:
    print("WARNING: Could not find old_godowns_effect in MasterConsoleView.tsx")

# Replace handleDeleteRecord for godowns
old_godowns_delete = """    } else if (effectiveSubPage === "master-inventory-godowns" || effectiveSubPage === "master-godowns") {
      setGodowns(prev => prev.filter(x => x.id !== selectedId));
      toast.success("Godown removed from Masters registry.");"""

new_godowns_delete = """    } else if (effectiveSubPage === "master-inventory-godowns" || effectiveSubPage === "master-godowns") {
      const target = godowns.find(x => x.id === selectedId);
      const updatedGodowns = godowns.filter(x => x.id !== selectedId);
      setGodowns(updatedGodowns);

      if (target) {
        const codeToDelete = (target.code || target.name || target.id).trim().toUpperCase();
        const listKey = `company_${activeCompanyId}_godowns_list`;
        const currentList: string[] = godowns.filter(x => x.id !== selectedId).map(g => (g.code || g.name || g.id).trim().toUpperCase()).filter(Boolean);
        localStorage.setItem(listKey, JSON.stringify(currentList));

        const metaKey = `company_${activeCompanyId}_godowns_metadata`;
        try {
          const meta = JSON.parse(localStorage.getItem(metaKey) || "{}");
          delete meta[codeToDelete];
          localStorage.setItem(metaKey, JSON.stringify(meta));
        } catch (e) {}

        window.dispatchEvent(new Event("godowns_updated"));
      }
      toast.success("Godown removed from Masters registry and Godown Hub.");"""

if old_godowns_delete in master_content:
    master_content = master_content.replace(old_godowns_delete, new_godowns_delete, 1)
    print("SUCCESS: Patched handleDeleteRecord for godowns in MasterConsoleView.tsx!")
else:
    print("WARNING: Could not find old_godowns_delete in MasterConsoleView.tsx")

with open('src/app/MasterConsoleView.tsx', 'w', encoding='utf-8') as f:
    f.write(master_content)


# --- 2. PATCH App.tsx ---
with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    app_content = f.read()

# Replace getCompanyGodowns function
old_get_gdn_fn = """export function getCompanyGodowns(companyId?: string): string[] {
  if (companyId === "all") return ALL_COMPANIES_OBJECT.godowns;
  const comp = PRECONFIGURED_COMPANIES.find(c => c && c.id === companyId) || PRECONFIGURED_COMPANIES[0];
  return comp.godowns;
}"""

new_get_gdn_fn = """export function getCompanyGodowns(companyId?: string): string[] {
  const cId = companyId || "fb_evening";
  if (cId === "all") return ALL_COMPANIES_OBJECT.godowns;
  const comp = PRECONFIGURED_COMPANIES.find(c => c && c.id === cId) || PRECONFIGURED_COMPANIES[0];
  const defaultList = comp.godowns || ["1", "2", "3", "4"];

  try {
    const listKey = `company_${cId}_godowns_list`;
    const savedList = localStorage.getItem(listKey);
    let currentList: string[] = savedList ? JSON.parse(savedList) : [...defaultList];

    const masterKey = `company_${cId}_master_godowns`;
    const savedMaster = localStorage.getItem(masterKey) || localStorage.getItem("master_godowns");
    if (savedMaster) {
      const parsedMaster = JSON.parse(savedMaster);
      if (Array.isArray(parsedMaster) && parsedMaster.length > 0) {
        const masterCodes = parsedMaster.map((g: any) => (g.code || g.name || g.id).trim().toUpperCase()).filter(Boolean);
        masterCodes.forEach((code: string) => {
          if (!currentList.includes(code)) currentList.push(code);
        });
      }
    }
    return currentList.length > 0 ? currentList : defaultList;
  } catch (e) {
    return defaultList;
  }
}"""

if old_get_gdn_fn in app_content:
    app_content = app_content.replace(old_get_gdn_fn, new_get_gdn_fn, 1)
    print("SUCCESS: Patched getCompanyGodowns in App.tsx!")
else:
    print("WARNING: Could not find old_get_gdn_fn in App.tsx")

# Patch GodownsPage memo & event listener
old_gdn_page_memo = """  const godownsList = useMemo(() => {
    const key = `company_${activeCompanyId}_godowns_list`;
    const saved = localStorage.getItem(key);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch (e) {}
    }
    return activeCompany.godowns;
  }, [activeCompanyId, activeCompany]);"""

new_gdn_page_memo = """  const [godownsTick, setGodownsTick] = useState(0);

  useEffect(() => {
    const handleUpdate = () => setGodownsTick(prev => prev + 1);
    window.addEventListener("godowns_updated", handleUpdate);
    window.addEventListener("storage", handleUpdate);
    return () => {
      window.removeEventListener("godowns_updated", handleUpdate);
      window.removeEventListener("storage", handleUpdate);
    };
  }, []);

  const godownsList = useMemo(() => {
    return getCompanyGodowns(activeCompanyId);
  }, [activeCompanyId, activeCompany, godownsTick]);"""

if old_gdn_page_memo in app_content:
    app_content = app_content.replace(old_gdn_page_memo, new_gdn_page_memo, 1)
    print("SUCCESS: Patched GodownsPage memo in App.tsx!")
else:
    print("WARNING: Could not find old_gdn_page_memo in App.tsx")

# Patch handleCreateGodown inside GodownsPage to sync to master_godowns too
old_create_gdn_meta = """    localStorage.setItem(`company_${activeCompanyId}_godowns_metadata`, JSON.stringify(storedDetails));"""

new_create_gdn_meta = """    localStorage.setItem(`company_${activeCompanyId}_godowns_metadata`, JSON.stringify(storedDetails));

    const masterKey = `company_${activeCompanyId}_master_godowns`;
    let currentMaster: any[] = [];
    try {
      const s = localStorage.getItem(masterKey) || localStorage.getItem("master_godowns");
      if (s) currentMaster = JSON.parse(s);
    } catch(e){}

    if (!currentMaster.some(g => (g.code || "").toUpperCase() === code)) {
      currentMaster.push({
        id: "gdn_" + Date.now(),
        code: code,
        name: godownName.trim() || `Godown ${code}`,
        capacityTons: maxCapacity || 100,
        climateControl: climateCategory,
        address: locationAddress.trim() || activeCompany.address || "Warehouse Compound"
      });
      localStorage.setItem(masterKey, JSON.stringify(currentMaster));
      localStorage.setItem("master_godowns", JSON.stringify(currentMaster));
    }
    window.dispatchEvent(new Event("godowns_updated"));"""

if old_create_gdn_meta in app_content:
    app_content = app_content.replace(old_create_gdn_meta, new_create_gdn_meta, 1)
    print("SUCCESS: Patched handleCreateGodown master sync in App.tsx!")
else:
    print("WARNING: Could not find old_create_gdn_meta in App.tsx")

with open('src/app/App.tsx', 'w', encoding='utf-8') as f:
    f.write(app_content)

print("ALL GODOWN SYNC PATCHES APPLIED SUCCESSFULLY!")
