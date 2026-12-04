export interface MenuItem {
  id: string;
  name: string;
  category: 'coffee' | 'dessert' | 'meal' | 'beverage';
  price: number;
  cost: number; // For net profit calculation
  stock: number; // Inventory tracking
  color: string;
  image: string; // URL for the menu item image
}

export interface OrderItem extends MenuItem {
  quantity: number;
  notes?: string; // Custom requests (e.g. "Less Ice")
}

export interface Order {
  id: string;
  tableId: number;
  items: OrderItem[];
  total: number;
  timestamp: Date;
  status: 'pending' | 'cooking' | 'ready' | 'completed' | 'refunded'; // Extended kitchen statuses
}

export interface Table {
  id: number;
  label: string;
  x: number;
  y: number;
  status: 'empty' | 'occupied';
  currentOrderId?: string;
}

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  type: 'order' | 'stock' | 'system' | 'success';
  timestamp: Date;
  read: boolean;
}

export interface StoreProfile {
  storeId?: string; // Consistent Firestore store slug across devices
  ownerId?: string; // Optional Firebase UID
  ownerEmail?: string; // Authenticated account email
  name: string;
  location: string;
  currency: string;
  taxRate: number;
  panNumber: string; // Tax Registration Number
  settlementAccount?: string; // Deprecated optional field
  logoIcon: 'coffee' | 'mountain' | 'cloud'; // Simple icon selection for demo
  themeColor: string;
  subscriptionStatus?: 'none' | 'monthly' | 'annual' | 'owned';
  subscriptionMonthsPaid?: number; // Tracker up to 12 for Rent-to-Own
  subscriptionStartDate?: string;
  subscriptionNextBillingDate?: string;
  floorCount?: 1 | 2 | 3; // Number of floors in the store layout
  updatedAt?: string; // ISO timestamp for reliable cross-device profile sync
}

export interface SalesData {
  date: string;
  revenue: number;
  profit: number;
}

export enum AppMode {
  POS = 'POS',
  DASHBOARD = 'DASHBOARD',
  SETTINGS = 'SETTINGS',
  KITCHEN = 'KITCHEN'
}