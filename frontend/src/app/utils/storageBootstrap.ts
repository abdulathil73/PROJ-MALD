import {
  Warehouse, Boxes
} from "lucide-react";

// Global blacklist of removed products requested by user
const REMOVED_PRODUCT_IDS = new Set([
  "p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9",
  "p_user_10", "p_user_38", "p_user_40", "p_user_41", "p_user_42", "p_user_43", "p_user_44",
  "p_d1", "p_f1", "p_v1", "p_p1", "p_pk1", "p_m1", "p_fr1"
]);

const REMOVED_PRODUCT_NAMES = new Set([
  "saffron", "cardamom", "turmeric", "black pepper", "almonds", "cashew nuts",
  "pistachios", "mangoes", "fresh onions", "olive oil-fgragrata-12x500ml",
  "beans", "coconut powder-royal-12x1kg", "full cream milk-promes-12x1ltr",
  "cashew", "local lettuce-bag", "pista", "anchor butter 250g", "jasmine rice 25kg",
  "local lettuce 5kg", "chicken whole 10x1200g", "corrugated cartons 50s",
  "garam masala 1kg", "frozen beef cutlet 5kg"
]);

export const isRemovedProduct = (p: any): boolean => {
  if (!p) return true;
  const pId = p.id ? String(p.id) : "";
  const pName = p.name ? String(p.name).toLowerCase().trim() : "";
  if (pId && REMOVED_PRODUCT_IDS.has(pId)) return true;
  if (pName && REMOVED_PRODUCT_NAMES.has(pName)) return true;
  if (typeof window !== "undefined") {
    try {
      const blRaw = localStorage.getItem("deleted_products_blacklist");
      if (blRaw) {
        const blacklist: string[] = JSON.parse(blRaw);
        if (pId && blacklist.includes(pId)) return true;
        if (pName && blacklist.includes(pName)) return true;
      }
    } catch(e){}
  }
  return false;
};

// Auto-purge removed items from browser localStorage on load
if (typeof window !== "undefined") {
  try {
    const keysToClean = [
      "custom_products_v2", "trading_app_products", "master_catalog_products",
      "company_fb_evening_products", "company_fb_fihara_products",
      "company_annlee_products", "company_city_sales_products", "company_all_products"
    ];
    keysToClean.forEach(key => {
      const raw = localStorage.getItem(key);
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const cleaned = parsed.filter((p: any) => !isRemovedProduct(p));
            localStorage.setItem(key, JSON.stringify(cleaned));
          }
        } catch(e){}
      }
    });



    // Ensure company godowns are configured with empty stock
    const cSalesListKey = "company_city_sales_godowns_list";
    const existingList = localStorage.getItem(cSalesListKey);
    if (!existingList || existingList === "[]") {
      localStorage.setItem(cSalesListKey, JSON.stringify(["CGD", "CGP", "CGU", "CSD", "CSU"]));
    }
    const cSalesMasterKey = "company_city_sales_master_godowns";
    const existingMaster = localStorage.getItem(cSalesMasterKey);
    if (!existingMaster || existingMaster === "[]") {
      localStorage.setItem(cSalesMasterKey, JSON.stringify([
        { code: "CGD", name: "CITY GODOWN DOWN", location: "ISZZUDDIN MAGU GROUND", temperature: "22°C Spices Ambient", capacityKg: 50000, managerName: "Warehouse Staff", status: "Active", notes: "", id: "gdn_cgd" },
        { code: "CGP", name: "CITY GODOWN PERISHABLE", location: "ISZZUDDIN MAGU PARTITION", temperature: "Cold/Chill", capacityKg: 20000, managerName: "Warehouse Staff", status: "Active", notes: "", id: "gdn_cgp" },
        { code: "CGU", name: "CITY GODOWN UP", location: "ISZZUDDIN MAGU 1ST FLOOR", temperature: "Ambient Dry Storage", capacityKg: 40000, managerName: "Warehouse Staff", status: "Active", notes: "", id: "gdn_cgu" },
        { code: "CSD", name: "CITY SHOP DOWN", location: "MOOSUM BAHARU GROUND", temperature: "Ambient Dry Storage", capacityKg: 15000, managerName: "Warehouse Staff", status: "Active", notes: "", id: "gdn_csd" },
        { code: "CSU", name: "CITY SHOP UP", location: "MOOSUM BAHARU 1ST/2ND FLOOR", temperature: "Ambient Dry Storage", capacityKg: 15000, managerName: "Warehouse Staff", status: "Active", notes: "", id: "gdn_csu" }
      ]));
    }
    const cSalesMetaKey = "company_city_sales_godowns_metadata";
    const existingMeta = localStorage.getItem(cSalesMetaKey);
    if (!existingMeta || existingMeta === "{}") {
      localStorage.setItem(cSalesMetaKey, JSON.stringify({
        "CGD": { name: "CITY GODOWN DOWN", code: "CGD", climate: "Ambient Dry Storage (20-25°C)", capacity: "50000 Units", manager: "Warehouse Staff", address: "ISZZUDDIN MAGU GROUND" },
        "CGP": { name: "CITY GODOWN PERISHABLE", code: "CGP", climate: "Cold Storage (2-8°C)", capacity: "20000 Units", manager: "Warehouse Staff", address: "ISZZUDDIN MAGU PARTITION" },
        "CGU": { name: "CITY GODOWN UP", code: "CGU", climate: "Ambient Dry Storage (20-25°C)", capacity: "40000 Units", manager: "Warehouse Staff", address: "ISZZUDDIN MAGU 1ST FLOOR" },
        "CSD": { name: "CITY SHOP DOWN", code: "CSD", climate: "Ambient Dry Storage (20-25°C)", capacity: "15000 Units", manager: "Warehouse Staff", address: "MOOSUM BAHARU GROUND" },
        "CSU": { name: "CITY SHOP UP", code: "CSU", climate: "Ambient Dry Storage (20-25°C)", capacity: "15000 Units", manager: "Warehouse Staff", address: "MOOSUM BAHARU 1ST/2ND FLOOR" }
      }));
    }

    // Ensure all standard master categories are configured
    const cSalesCatsKey = "company_city_sales_master_categories";
    const existingCats = localStorage.getItem(cSalesCatsKey);
    if (!existingCats || existingCats === "[]") {
      const defaultCatsList = [
        { id: "cat-1", name: "Spices", hsnCode: "0910", gstRate: 0, description: "Whole and ground spices" },
        { id: "cat-2", name: "Vegetables", hsnCode: "0701", gstRate: 0, description: "Fresh and farm vegetables" },
        { id: "cat-3", name: "Fruits", hsnCode: "0803", gstRate: 0, description: "Fresh tropical and imported fruits" },
        { id: "cat-4", name: "Perishables", hsnCode: "0407", gstRate: 0, description: "Daily fresh eggs and perishable goods" },
        { id: "cat-5", name: "Food Stuff", hsnCode: "2106", gstRate: 0, description: "Essential groceries and dry food items" },
        { id: "cat-6", name: "Dairy Products", hsnCode: "0401", gstRate: 0, description: "Milk, butter, cheese and dairy goods" },
        { id: "cat-7", name: "Frozen Foods", hsnCode: "0207", gstRate: 0, description: "Poultry, meat, and frozen sausages" },
        { id: "cat-8", name: "Cooking Oil", hsnCode: "1509", gstRate: 0, description: "Edible and cooking oils" },
        { id: "cat-9", name: "Dry Fruits", hsnCode: "0801", gstRate: 0, description: "Cashews, almonds, pistachios and nuts" },
        { id: "cat-10", name: "Masala", hsnCode: "0907", gstRate: 0, description: "Seasonings, powders and spice mixes" },
        { id: "cat-11", name: "Packing Material", hsnCode: "4819", gstRate: 0, description: "Boxes, cartons, containers and bags" },
        { id: "cat-12", name: "Beverages", hsnCode: "2202", gstRate: 0, description: "Juices, drinks, and syrups" }
      ];
      localStorage.setItem(cSalesCatsKey, JSON.stringify(defaultCatsList));
      localStorage.setItem("master_categories", JSON.stringify(defaultCatsList));
    }
  } catch(e){}
}
