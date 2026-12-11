import { useEffect, useState, type FormEvent } from 'react';
import { type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { LogOut, Package, Phone, Plus, Settings, ShieldCheck, Trash2, X } from 'lucide-react';
import { ADMIN_EMAIL, db, handleFirestoreError, OperationType } from '../firebase';
import { INITIAL_PRODUCTS } from '../data/catalog';
import {
  VALIDATION_LIMITS,
  type InquiryRecord,
  type OrderRecord,
  type OrderStatus,
  type Product,
  type ProductCategory,
  type StoreSettings,
} from '../types/store';

interface AccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  authReady: boolean;
  onSignIn: () => Promise<User | null>;
  onSignOut: () => Promise<void>;
  storeSettings: StoreSettings;
  onStoreSettingsUpdated: (next: StoreSettings) => void;
  products: Product[];
  onRefreshProducts: () => Promise<void>;
  recentLocalOrder: OrderRecord | null;
}

export function AccountModal({
  isOpen,
  onClose,
  user,
  authReady,
  onSignIn,
  onSignOut,
  storeSettings,
  onStoreSettingsUpdated,
  products,
  onRefreshProducts,
  recentLocalOrder,
}: AccountModalProps) {
  const isAdmin = Boolean(user?.email === ADMIN_EMAIL && user?.emailVerified);
  const [activeTab, setActiveTab] = useState<'orders' | 'admin-orders' | 'admin-store'>('orders');
  const [myOrders, setMyOrders] = useState<OrderRecord[]>([]);
  const [allOrders, setAllOrders] = useState<OrderRecord[]>([]);
  const [inquiries, setInquiries] = useState<InquiryRecord[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  // Store Settings Editor
  const [phoneInput, setPhoneInput] = useState(storeSettings.phoneNumber);
  const [whatsappInput, setWhatsappInput] = useState(storeSettings.whatsappNumber);
  const [emailInput, setEmailInput] = useState(storeSettings.email);
  const [taglineInput, setTaglineInput] = useState(storeSettings.tagline);
  const [thresholdInput, setThresholdInput] = useState(String(storeSettings.freeDeliveryThreshold));

  // New Product Form
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState('650');
  const [newCategory, setNewCategory] = useState<ProductCategory>('Scrunchies');
  const [newDesc, setNewDesc] = useState('');
  const [newImageKey, setNewImageKey] = useState('scrunchie-satin');

  useEffect(() => {
    setPhoneInput(storeSettings.phoneNumber);
    setWhatsappInput(storeSettings.whatsappNumber);
    setEmailInput(storeSettings.email);
    setTaglineInput(storeSettings.tagline);
    setThresholdInput(String(storeSettings.freeDeliveryThreshold));
  }, [storeSettings]);

  const mapOrderDoc = (id: string, data: Record<string, unknown>): OrderRecord => ({
    id,
    customerId: String(data.customerId ?? ''),
    customerName: String(data.customerName ?? ''),
    customerEmail: String(data.customerEmail ?? ''),
    customerPhone: String(data.customerPhone ?? ''),
    customerCity: String(data.customerCity ?? ''),
    customerAddress: String(data.customerAddress ?? ''),
    items: Array.isArray(data.items) ? (data.items as OrderRecord['items']) : [],
    itemCount: Number(data.itemCount ?? 0),
    totalAmount: Number(data.totalAmount ?? 0),
    paymentMethod: (data.paymentMethod as OrderRecord['paymentMethod']) ?? 'Cash on Delivery',
    status: (data.status as OrderStatus) ?? 'pending',
    storeContactPhone: String(data.storeContactPhone ?? storeSettings.phoneNumber),
    createdAtMs:
      data.createdAt && typeof (data.createdAt as { toMillis?: () => number }).toMillis === 'function'
        ? (data.createdAt as { toMillis: () => number }).toMillis()
        : Date.now(),
  });

  useEffect(() => {
    if (!isOpen || !authReady || !user) return;
    let cancelled = false;

    async function fetchOrders() {
      setLoadingOrders(true);
      try {
        const q = query(
          collection(db, 'orders'),
          where('customerId', '==', user!.uid),
          orderBy('createdAt', 'desc'),
          limit(25)
        );
        const snap = await getDocs(q);
        if (!cancelled) {
          setMyOrders(snap.docs.map((d) => mapOrderDoc(d.id, d.data())));
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'orders');
      } finally {
        if (!cancelled) setLoadingOrders(false);
      }
    }

    void fetchOrders();
    return () => {
      cancelled = true;
    };
  }, [isOpen, authReady, user, recentLocalOrder]);

  useEffect(() => {
    if (!isOpen || !authReady || !isAdmin) return;
    let cancelled = false;

    async function fetchAdminData() {
      try {
        const ordersQuery = query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(50));
        const ordersSnap = await getDocs(ordersQuery);
        if (!cancelled) {
          setAllOrders(ordersSnap.docs.map((d) => mapOrderDoc(d.id, d.data())));
        }

        const inqQuery = query(collection(db, 'inquiries'), orderBy('createdAt', 'desc'), limit(30));
        const inqSnap = await getDocs(inqQuery);
        if (!cancelled) {
          setInquiries(
            inqSnap.docs.map((d) => {
              const data = d.data();
              return {
                id: d.id,
                customerId: String(data.customerId ?? ''),
                name: String(data.name ?? ''),
                phone: String(data.phone ?? ''),
                message: String(data.message ?? ''),
                status: (data.status as 'new' | 'replied') ?? 'new',
                createdAtMs:
                  data.createdAt && typeof data.createdAt.toMillis === 'function'
                    ? data.createdAt.toMillis()
                    : Date.now(),
              };
            })
          );
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'orders');
      }
    }

    void fetchAdminData();
    return () => {
      cancelled = true;
    };
  }, [isOpen, authReady, isAdmin, activeTab]);

  if (!isOpen) return null;

  const handleCancelOrder = async (orderId: string) => {
    try {
      await updateDoc(doc(db, 'orders', orderId), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
      setMyOrders((prev) =>
        prev.map((o) => (o.id === orderId ? { ...o, status: 'cancelled' } : o))
      );
      setStatusMessage('Order cancelled.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}`);
    }
  };

  const handleAdminUpdateOrderStatus = async (orderId: string, status: OrderStatus) => {
    try {
      await updateDoc(doc(db, 'orders', orderId), {
        status,
        updatedAt: serverTimestamp(),
      });
      setAllOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status } : o)));
      setStatusMessage(`Order updated to ${status}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}`);
    }
  };

  const handleSaveStoreSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!VALIDATION_LIMITS.phonePattern.test(phoneInput.trim())) {
      setStatusMessage('Enter a valid phone number.');
      return;
    }

    const nextSettings: StoreSettings = {
      storeName: 'Rose Gallery',
      phoneNumber: phoneInput.trim(),
      whatsappNumber: whatsappInput.trim() || phoneInput.trim(),
      email: emailInput.trim() || 'rosegallery@example.com',
      tagline: taglineInput.trim() || 'Your little world of comfort and beauty.',
      freeDeliveryThreshold: Math.max(0, Number(thresholdInput) || 2500),
    };

    try {
      await setDoc(doc(db, 'storeSettings', 'public'), {
        ...nextSettings,
        updatedAt: serverTimestamp(),
      });
      onStoreSettingsUpdated(nextSettings);
      setStatusMessage('Store settings & phone number saved to Firebase.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'storeSettings/public');
    }
  };

  const handleSyncCatalogToFirestore = async () => {
    try {
      const batchSlice = INITIAL_PRODUCTS.slice(0, 15);
      for (const item of batchSlice) {
        await setDoc(doc(db, 'products', item.id), {
          name: item.name,
          price: item.price,
          category: item.category,
          description: item.description,
          imageKey: item.imageKey,
          inStock: item.inStock,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await onRefreshProducts();
      setStatusMessage('Catalog synced to Firestore.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'products');
    }
  };

  const handleAddProduct = async (e: FormEvent) => {
    e.preventDefault();
    const id = `prod-${Date.now()}`;
    try {
      await setDoc(doc(db, 'products', id), {
        name: newName.trim().slice(0, 100),
        price: Math.max(1, Number(newPrice) || 500),
        category: newCategory,
        description: newDesc.trim().slice(0, 400) || 'Rose Gallery boutique piece.',
        imageKey: newImageKey,
        inStock: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNewName('');
      setNewDesc('');
      await onRefreshProducts();
      setStatusMessage('New product added to Firestore.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `products/${id}`);
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    try {
      await deleteDoc(doc(db, 'products', productId));
      await onRefreshProducts();
      setStatusMessage('Product removed from Firestore.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `products/${productId}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Account and Order History"
        className="w-full max-w-3xl max-h-[88vh] bg-[#fcfaf9] border border-stone-200 rounded-xl flex flex-col overflow-hidden shadow-2xl"
      >
        <div className="px-6 py-4 bg-white border-b border-stone-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Package className="w-5 h-5 text-[#8f4059] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-serif text-xl font-semibold text-stone-900 truncate">
                {user ? user.displayName || user.email : 'Customer Account'}
              </h2>
              {user && (
                <p className="text-xs text-stone-500 truncate">{user.email}</p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {user && (
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-700 border border-stone-300 hover:bg-stone-100 rounded-md cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="p-2 text-stone-500 hover:text-stone-900 rounded-md cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {!user ? (
          <div className="p-10 text-center space-y-4">
            <h3 className="font-serif text-2xl font-semibold text-stone-900">
              Track Your Orders
            </h3>
            <p className="text-sm text-stone-600 max-w-md mx-auto">
              Sign in with Google to view your saved Rose Gallery orders, sync your bag across devices, or contact support on {storeSettings.phoneNumber}.
            </p>
            <button
              type="button"
              onClick={() => void onSignIn()}
              className="px-6 py-2.5 text-sm font-medium text-white bg-[#8f4059] hover:bg-[#763248] rounded-md transition-colors cursor-pointer"
            >
              Sign in with Google
            </button>
          </div>
        ) : (
          <>
            <div className="px-6 pt-3 bg-white border-b border-stone-200 flex items-center gap-6 overflow-x-auto">
              <button
                type="button"
                onClick={() => setActiveTab('orders')}
                className={`pb-3 text-sm font-medium border-b-2 whitespace-nowrap cursor-pointer ${
                  activeTab === 'orders'
                    ? 'border-[#8f4059] text-stone-900'
                    : 'border-transparent text-stone-500 hover:text-stone-900'
                }`}
              >
                My Orders ({myOrders.length})
              </button>
              {isAdmin && (
                <>
                  <button
                    type="button"
                    onClick={() => setActiveTab('admin-orders')}
                    className={`pb-3 text-sm font-medium border-b-2 whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer ${
                      activeTab === 'admin-orders'
                        ? 'border-[#8f4059] text-stone-900'
                        : 'border-transparent text-stone-500 hover:text-stone-900'
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4 text-[#8f4059]" />
                    <span>All Store Orders ({allOrders.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('admin-store')}
                    className={`pb-3 text-sm font-medium border-b-2 whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer ${
                      activeTab === 'admin-store'
                        ? 'border-[#8f4059] text-stone-900'
                        : 'border-transparent text-stone-500 hover:text-stone-900'
                    }`}
                  >
                    <Settings className="w-4 h-4 text-[#8f4059]" />
                    <span>Store Database & Number</span>
                  </button>
                </>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {statusMessage && (
                <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-3 py-2">
                  {statusMessage}
                </p>
              )}

              {activeTab === 'orders' && (
                <div className="space-y-4">
                  {loadingOrders ? (
                    <p className="text-sm text-stone-500">Loading your orders...</p>
                  ) : myOrders.length === 0 ? (
                    <p className="text-sm text-stone-600">
                      You have not placed any orders yet. Add items to your bag to place your first order.
                    </p>
                  ) : (
                    myOrders.map((order) => (
                      <div key={order.id} className="bg-white border border-stone-200 rounded-lg p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-2.5">
                          <div className="text-xs text-stone-600">
                            <span className="font-mono font-semibold text-stone-900">
                              #{order.id.slice(-6).toUpperCase()}
                            </span>
                            <span className="mx-2">·</span>
                            <span>{new Date(order.createdAtMs).toLocaleDateString()}</span>
                            <span className="mx-2">·</span>
                            <span className="capitalize font-medium text-[#8f4059]">{order.status}</span>
                          </div>
                          <span className="text-sm font-semibold font-mono tabular-nums text-stone-900">
                            Rs. {order.totalAmount.toLocaleString('en-PK')}
                          </span>
                        </div>
                        <div className="text-xs text-stone-600 space-y-1">
                          {order.items.map((item) => (
                            <div key={item.productId} className="flex justify-between">
                              <span>
                                {item.name} × {item.quantity}
                              </span>
                              <span className="font-mono tabular-nums">
                                Rs. {(item.price * item.quantity).toLocaleString('en-PK')}
                              </span>
                            </div>
                          ))}
                        </div>
                        <div className="flex items-center justify-between pt-2 border-t border-stone-100 text-xs text-stone-500">
                          <span>
                            {order.customerCity} · {order.customerPhone}
                          </span>
                          {order.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => void handleCancelOrder(order.id)}
                              className="text-rose-700 hover:underline font-medium cursor-pointer"
                            >
                              Cancel Order
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === 'admin-orders' && isAdmin && (
                <div className="space-y-4">
                  <h3 className="font-serif text-lg font-semibold text-stone-900">
                    Customer Orders ({allOrders.length})
                  </h3>
                  {allOrders.length === 0 ? (
                    <p className="text-sm text-stone-500">No orders in Firestore yet.</p>
                  ) : (
                    allOrders.map((order) => (
                      <div key={order.id} className="bg-white border border-stone-200 rounded-lg p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs text-stone-700">
                            <span className="font-mono font-semibold text-stone-900">
                              #{order.id.slice(-6).toUpperCase()}
                            </span>
                            <span className="mx-2">·</span>
                            <span className="font-medium">{order.customerName}</span>
                            <span className="mx-2">·</span>
                            <span>{order.customerPhone}</span>
                          </div>
                          <select
                            value={order.status}
                            aria-label={`Update status for order ${order.id}`}
                            onChange={(e) =>
                              void handleAdminUpdateOrderStatus(order.id, e.target.value as OrderStatus)
                            }
                            className="text-xs border border-stone-300 rounded px-2 py-1 bg-white"
                          >
                            <option value="pending">Pending</option>
                            <option value="confirmed">Confirmed</option>
                            <option value="shipped">Shipped</option>
                            <option value="delivered">Delivered</option>
                            <option value="cancelled">Cancelled</option>
                          </select>
                        </div>
                        <p className="text-xs text-stone-500">
                          {order.customerAddress}, {order.customerCity} ({order.paymentMethod})
                        </p>
                        <div className="text-xs text-stone-700 flex justify-between font-medium">
                          <span>
                            {order.items.map((i) => `${i.name} ×${i.quantity}`).join(', ')}
                          </span>
                          <span className="font-mono tabular-nums">
                            Rs. {order.totalAmount.toLocaleString('en-PK')}
                          </span>
                        </div>
                      </div>
                    ))
                  )}

                  {inquiries.length > 0 && (
                    <div className="pt-4 space-y-3">
                      <h3 className="font-serif text-lg font-semibold text-stone-900">
                        Customer Messages ({inquiries.length})
                      </h3>
                      {inquiries.map((inq) => (
                        <div key={inq.id} className="bg-white border border-stone-200 rounded-lg p-3 text-xs space-y-1">
                          <div className="flex justify-between font-medium text-stone-900">
                            <span>
                              {inq.name} · {inq.phone}
                            </span>
                            <span className="capitalize text-[#8f4059]">{inq.status}</span>
                          </div>
                          <p className="text-stone-600">{inq.message}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'admin-store' && isAdmin && (
                <div className="space-y-6">
                  <form
                    onSubmit={handleSaveStoreSettings}
                    className="bg-white border border-stone-200 rounded-lg p-5 space-y-4"
                  >
                    <div className="flex items-center gap-2">
                      <Phone className="w-4 h-4 text-[#8f4059]" />
                      <h3 className="font-serif text-lg font-semibold text-stone-900">
                        Store Contact & Delivery Settings
                      </h3>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-stone-700 mb-1">
                          Store Phone Number
                        </label>
                        <input
                          type="tel"
                          required
                          value={phoneInput}
                          onChange={(e) => setPhoneInput(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-stone-700 mb-1">
                          WhatsApp Number
                        </label>
                        <input
                          type="tel"
                          required
                          value={whatsappInput}
                          onChange={(e) => setWhatsappInput(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-stone-700 mb-1">
                          Contact Email
                        </label>
                        <input
                          type="email"
                          required
                          value={emailInput}
                          onChange={(e) => setEmailInput(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-stone-700 mb-1">
                          Free Delivery Threshold (Rs.)
                        </label>
                        <input
                          type="number"
                          min={0}
                          required
                          value={thresholdInput}
                          onChange={(e) => setThresholdInput(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Announcement Tagline
                      </label>
                      <input
                        type="text"
                        required
                        value={taglineInput}
                        onChange={(e) => setTaglineInput(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                      />
                    </div>
                    <button
                      type="submit"
                      className="px-4 py-2 text-xs font-medium text-white bg-[#8f4059] hover:bg-[#763248] rounded-md cursor-pointer"
                    >
                      Save Store Settings to Firebase
                    </button>
                  </form>

                  <div className="bg-white border border-stone-200 rounded-lg p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-serif text-lg font-semibold text-stone-900">
                        Firestore Product Catalog ({products.length})
                      </h3>
                      <button
                        type="button"
                        onClick={() => void handleSyncCatalogToFirestore()}
                        className="px-3 py-1.5 text-xs font-medium text-[#8f4059] border border-[#8f4059] rounded-md hover:bg-[#8f4059]/5 cursor-pointer"
                      >
                        Sync 15 Rose Gallery Items to Firestore
                      </button>
                    </div>

                    <form onSubmit={handleAddProduct} className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-stone-100">
                      <input
                        type="text"
                        required
                        placeholder="New product name"
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        className="px-3 py-2 text-sm border border-stone-300 rounded-md"
                      />
                      <div className="flex gap-2">
                        <input
                          type="number"
                          required
                          min={1}
                          placeholder="Price (Rs.)"
                          value={newPrice}
                          onChange={(e) => setNewPrice(e.target.value)}
                          className="w-28 px-3 py-2 text-sm border border-stone-300 rounded-md"
                        />
                        <select
                          value={newCategory}
                          onChange={(e) => setNewCategory(e.target.value as ProductCategory)}
                          className="flex-1 px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                        >
                          <option value="Scrunchies">Scrunchies</option>
                          <option value="Sleepwear">Sleepwear</option>
                          <option value="Hair Accessories">Hair Accessories</option>
                        </select>
                      </div>
                      <input
                        type="text"
                        required
                        placeholder="Short description"
                        value={newDesc}
                        onChange={(e) => setNewDesc(e.target.value)}
                        className="px-3 py-2 text-sm border border-stone-300 rounded-md"
                      />
                      <div className="flex gap-2">
                        <select
                          value={newImageKey}
                          onChange={(e) => setNewImageKey(e.target.value)}
                          className="flex-1 px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                        >
                          <option value="scrunchie-satin">Pink Satin Scrunchie Photo</option>
                          <option value="scrunchie-floral">Floral Scrunchie Photo</option>
                          <option value="sleepwear-satin">Rose Satin Sleepwear Photo</option>
                          <option value="sleepwear-cotton">Classic Cotton Sleepwear Photo</option>
                          <option value="accessories-pearl">Hair Accessories Photo</option>
                        </select>
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-white bg-[#8f4059] hover:bg-[#763248] rounded-md cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add</span>
                        </button>
                      </div>
                    </form>

                    <div className="max-h-48 overflow-y-auto divide-y divide-stone-100">
                      {products.map((p) => (
                        <div key={p.id} className="py-2 flex items-center justify-between text-xs">
                          <span>
                            <strong className="text-stone-900">{p.name}</strong> · {p.category} · Rs.{' '}
                            {p.price.toLocaleString('en-PK')}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleDeleteProduct(p.id)}
                            aria-label={`Delete ${p.name}`}
                            className="p-1 text-stone-400 hover:text-rose-700 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
