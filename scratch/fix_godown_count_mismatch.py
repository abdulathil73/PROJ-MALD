import re

with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    app_text = f.read()

# 1. Reset PRECONFIGURED_COMPANIES godowns arrays to []
old_companies = """export const PRECONFIGURED_COMPANIES: CompanyBranch[] = [
  {
    id: "fb_evening",
    name: "F&B Evening Store Pvt Ltd",
    code: "FBES",
    godownCount: 4,
    godowns: ["1", "2", "3", "4"],
    address: "Bodu Thakurufaanu Magu, Male', Maldives",
    phone: "+960 331 4001",
    gstNo: "GST1001FBES"
  },
  {
    id: "fb_fihara",
    name: "F&B Evening Store Fihara Pvt Ltd",
    code: "FBEF",
    godownCount: 3,
    godowns: ["1", "2", "3"],
    address: "Ameenee Magu, Male', Maldives",
    phone: "+960 332 4002",
    gstNo: "GST1002FBEF"
  },
  {
    id: "annlee",
    name: "Annlee Pvt Ltd",
    code: "ANNL",
    godownCount: 4,
    godowns: ["1", "2", "3", "4"],
    address: "Hithigas Magu, Hulhumale', Maldives",
    phone: "+960 333 4003",
    gstNo: "GST1003ANNL"
  },
  {
    id: "city_sales",
    name: "City Sales Pvt Ltd",
    code: "CITY",
    godownCount: 7,
    godowns: ["1", "2", "3", "4", "5", "6", "7"],
    address: "Chaandhanee Magu, Male', Maldives",
    phone: "+960 334 4004",
    gstNo: "GST1004CITY"
  }
];"""

new_companies = """export const PRECONFIGURED_COMPANIES: CompanyBranch[] = [
  {
    id: "fb_evening",
    name: "F&B Evening Store Pvt Ltd",
    code: "FBES",
    godownCount: 0,
    godowns: [],
    address: "Bodu Thakurufaanu Magu, Male', Maldives",
    phone: "+960 331 4001",
    gstNo: "GST1001FBES"
  },
  {
    id: "fb_fihara",
    name: "F&B Evening Store Fihara Pvt Ltd",
    code: "FBEF",
    godownCount: 0,
    godowns: [],
    address: "Ameenee Magu, Male', Maldives",
    phone: "+960 332 4002",
    gstNo: "GST1002FBEF"
  },
  {
    id: "annlee",
    name: "Annlee Pvt Ltd",
    code: "ANNL",
    godownCount: 0,
    godowns: [],
    address: "Hithigas Magu, Hulhumale', Maldives",
    phone: "+960 333 4003",
    gstNo: "GST1003ANNL"
  },
  {
    id: "city_sales",
    name: "City Sales Pvt Ltd",
    code: "CITY",
    godownCount: 0,
    godowns: [],
    address: "Chaandhanee Magu, Male', Maldives",
    phone: "+960 334 4004",
    gstNo: "GST1004CITY"
  }
];"""

if old_companies in app_text:
    app_text = app_text.replace(old_companies, new_companies, 1)
    print("SUCCESS: Reset PRECONFIGURED_COMPANIES default godowns to []!")

# 2. Update ALL_COMPANIES_OBJECT
old_all_obj = """export const ALL_COMPANIES_OBJECT: CompanyBranch = {
  id: "all",
  name: "ALL COMPANIES (Combined Enterprise Suite)",
  code: "ALL",
  godownCount: 18,
  godowns: ["1", "2", "3", "4", "5", "6", "7"],
  address: "All 4 Branch Outlets & Godown Hubs",
  phone: "+960 300 0000",
  gstNo: "GST-ENTERPRISE-ALL"
};"""

new_all_obj = """export const ALL_COMPANIES_OBJECT: CompanyBranch = {
  id: "all",
  name: "ALL COMPANIES (Combined Enterprise Suite)",
  code: "ALL",
  godownCount: 0,
  godowns: [],
  address: "All 4 Branch Outlets & Godown Hubs",
  phone: "+960 300 0000",
  gstNo: "GST-ENTERPRISE-ALL"
};"""

if old_all_obj in app_text:
    app_text = app_text.replace(old_all_obj, new_all_obj, 1)

# 3. Update getCompanyGodowns function to return live godowns array
old_gdn_fn = """export function getCompanyGodowns(companyId?: string): string[] {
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

new_gdn_fn = """export function getCompanyGodowns(companyId?: string): string[] {
  const cId = companyId || "fb_evening";
  try {
    if (cId === "all") {
      const allGodowns = new Set<string>();
      ["fb_evening", "fb_fihara", "annlee", "city_sales"].forEach(compKey => {
        getCompanyGodowns(compKey).forEach(g => allGodowns.add(g));
      });
      return Array.from(allGodowns);
    }

    const listKey = `company_${cId}_godowns_list`;
    const savedList = localStorage.getItem(listKey);
    if (savedList) {
      const parsed = JSON.parse(savedList);
      if (Array.isArray(parsed)) return parsed;
    }

    const masterKey = `company_${cId}_master_godowns`;
    const savedMaster = localStorage.getItem(masterKey) || localStorage.getItem("master_godowns");
    if (savedMaster) {
      const parsedMaster = JSON.parse(savedMaster);
      if (Array.isArray(parsedMaster)) {
        return parsedMaster.map((g: any) => (g.code || g.name || g.id).trim().toUpperCase()).filter(Boolean);
      }
    }

    return [];
  } catch (e) {
    return [];
  }
}"""

if old_gdn_fn in app_text:
    app_text = app_text.replace(old_gdn_fn, new_gdn_fn, 1)
    print("SUCCESS: Updated getCompanyGodowns function!")

with open('src/app/App.tsx', 'w', encoding='utf-8') as f:
    f.write(app_text)

print("PATCHED GODOWN MISMATCH FIX IN APP.TSX!")
