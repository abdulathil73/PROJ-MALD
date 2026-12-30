export type Godown = string;
export type Category = "Spices" | "Dry Fruits" | "Fruits" | "Vegetables" | "Other";

export interface Product {
  id: string;
  name: string;
  category: Category;
  unit: string;
  packingType?: string;
  packingTypes?: string[];
  buyPrice: number;
  sellPrice: number;
  isPerishable: boolean;
  expiryDays: number;
}

export interface Customer {
  id: string;
  name: string;
  address: string;
  country?: string;
  phone: string;
  gstNo: string;
}

export interface Supplier {
  id: string;
  name: string;
  address: string;
  country?: string;
  phone: string;
  gstNo: string;
}

export interface InvoiceItem {
  productId: string;
  godown: Godown;
  quantity: number;
  pricePerUnit: number; // rate
  gstPercent: number;
  subTotal: number;
  grandTotal: number;
  expiryDate?: string; // Calculated for perishable imports
  expectedDeliveryDate?: string;
  buyPrice?: number; // Buying rate / acquisition cost at time of sale
  deliveryStatus?: "delivered" | "not_delivered" | "";
}

export interface StockEntry {
  id: string;
  productId: string; // fallback
  godown: Godown;    // fallback
  type: "in" | "out";
  quantity: number;   // fallback
  pricePerUnit: number; // fallback
  date: string; // YYYY-MM-DD
  dueDate?: string; // Credit payment due date
  expiryDate?: string; // Calculated for perishable imports
  expectedDeliveryDate?: string; // Expected delivery date for logistics purchases
  partner: string; // Supplier (in) or Customer (out)
  note: string;
  subType?: string; // quotation | billing | delivery_note | credit_note | purchase_order | grn | debit_note
  
  // Invoice details
  paymentType?: "cash" | "card" | "transfer" | "credit";
  partnerAddress?: string;
  partnerPhone?: string;
  partnerGST?: string;
  gstPercent?: number; // fallback
  subTotal?: number;
  grandTotal?: number;
  invoiceNo?: string;
  
  items?: InvoiceItem[];
  payments?: { method: "cash" | "card" | "transfer" | "credit"; amount: number }[];
  paidAmount?: number;
  isPaid?: boolean;
  deliveryStatus?: "delivered" | "not_delivered" | "";
  finalDeliveryStatus?: "delivered" | "not_delivered";
  finalDeliveredAt?: string;
  finalDeliveredBy?: string;
  godownDeliveryStatus?: Record<string, "delivered" | "not_delivered" | "">;
  productDeliveryStatus?: Record<string, "delivered" | "not_delivered" | "">;
  billedInvoiceNo?: string;
  isBilled?: boolean;
  quotationNo?: string;
  pulledQuotationId?: string;
  holdStock?: boolean;
  quotationStatus?: "active" | "billed" | "cancelled";
  isCancelled?: boolean;
  cancelledAt?: string;
}

export type VoucherType = "payment" | "receipt" | "contra" | "usd_contra" | "journal";

export interface Voucher {
  id: string;
  voucherNo: string;
  type: VoucherType;
  date: string; // YYYY-MM-DD
  debitAccount: string;
  creditAccount: string;
  amount: number;
  mode: "cash" | "bank" | "online" | "cheque" | "journal";
  referenceNo?: string;
  narration: string;
  currency?: "MVR" | "USD" | string;
  usdAmount?: number;
  exchangeRate?: number;
}

export interface SpoilageRecord {
  id: string;
  spoilageNo: string;
  productId: string;
  productName: string;
  godown: Godown;
  quantity: number;
  unit: string;
  unitCost: number;
  totalLoss: number;
  date: string;
  reason: string;
  loggedBy?: string;
  notes?: string;
}

export interface EmployeeUser {
  id: string;
  employeeId: string;
  employeeName: string;
  username?: string;
  password?: string;
  role: string;
  responsibility?: string;
  dateOfBirth?: string;
  dateOfJoin?: string;
  dateOfRejoin?: string;
  passportNumber?: string;
  passportIssue?: string;
  passportExpiry?: string;
  workPermitNumber?: string;
  workPermitIssue?: string;
  workPermitExpiry?: string;
  visaNumber?: string;
  visaIssue?: string;
  visaExpiry?: string;
  insuranceNumber?: string;
  insuranceIssue?: string;
  insuranceExpiry?: string;
  healthMedicalNumber?: string;
  healthMedicalIssue?: string;
  healthMedicalExpiry?: string;
  basicSalary?: number;
  allowances?: number;
  overtime?: number;
  totalSalary?: number;
  allowedFeatures?: string[];
  featurePermissions?: Record<string, { edit: boolean; display: boolean; delete: boolean }>;
}
