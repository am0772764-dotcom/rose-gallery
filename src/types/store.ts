export type ProductCategory = 'Scrunchies' | 'Sleepwear' | 'Hair Accessories';

export interface Product {
  id: string;
  name: string;
  price: number;
  category: ProductCategory;
  description: string;
  imageKey: string;
  inStock: boolean;
}

export interface CartItem {
  productId: string;
  quantity: number;
}

export interface OrderLineItem {
  productId: string;
  name: string;
  price: number;
  quantity: number;
}

export type OrderStatus = 'pending' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';

export interface OrderRecord {
  id: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  customerCity: string;
  customerAddress: string;
  items: OrderLineItem[];
  itemCount: number;
  totalAmount: number;
  paymentMethod: 'Cash on Delivery' | 'WhatsApp Confirm';
  status: OrderStatus;
  storeContactPhone: string;
  createdAtMs: number;
}

export interface StoreSettings {
  storeName: string;
  phoneNumber: string;
  whatsappNumber: string;
  email: string;
  tagline: string;
  freeDeliveryThreshold: number;
}

export interface ReviewRecord {
  id: string;
  authorId: string;
  authorName: string;
  rating: number;
  comment: string;
  createdAtMs: number;
}

export interface InquiryRecord {
  id: string;
  customerId: string;
  name: string;
  phone: string;
  message: string;
  status: 'new' | 'replied';
  createdAtMs: number;
}

export const STORE_PHONE_NUMBER = '03708758160';
export const STORE_WHATSAPP_INTL = '923708758160';

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  storeName: 'Rose Gallery',
  phoneNumber: STORE_PHONE_NUMBER,
  whatsappNumber: STORE_PHONE_NUMBER,
  email: 'rosegallery@example.com',
  tagline: 'Your little world of comfort and beauty.',
  freeDeliveryThreshold: 2500,
};

export const VALIDATION_LIMITS = {
  nameMax: 100,
  phonePattern: /^[0-9+\-\s]{7,25}$/,
  cityMax: 80,
  addressMax: 300,
  commentMax: 400,
  messageMax: 600,
  maxCartItems: 25,
};
