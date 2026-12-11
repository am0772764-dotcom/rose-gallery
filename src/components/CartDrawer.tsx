import { useState, type FormEvent } from 'react';
import { type User } from 'firebase/auth';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { CheckCircle2, MessageCircle, Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { resolveProductImage } from '../data/catalog';
import {
  STORE_WHATSAPP_INTL,
  VALIDATION_LIMITS,
  type CartItem,
  type OrderLineItem,
  type OrderRecord,
  type Product,
  type StoreSettings,
} from '../types/store';

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  cart: CartItem[];
  products: Product[];
  storeSettings: StoreSettings;
  user: User | null;
  onSignIn: () => Promise<User | null>;
  onUpdateQuantity: (productId: string, delta: number) => void;
  onRemoveItem: (productId: string) => void;
  onClearCart: () => void;
  onOrderCreated: (order: OrderRecord) => void;
}

export function CartDrawer({
  isOpen,
  onClose,
  cart,
  products,
  storeSettings,
  user,
  onSignIn,
  onUpdateQuantity,
  onRemoveItem,
  onClearCart,
  onOrderCreated,
}: CartDrawerProps) {
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerCity, setCustomerCity] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'Cash on Delivery' | 'WhatsApp Confirm'>(
    'Cash on Delivery'
  );
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirmedOrder, setConfirmedOrder] = useState<OrderRecord | null>(null);

  if (!isOpen) return null;

  const lineItems: (OrderLineItem & { imageKey: string })[] = cart
    .map((entry) => {
      const product = products.find((p) => p.id === entry.productId);
      if (!product) return null;
      return {
        productId: product.id,
        name: product.name.slice(0, 100),
        price: product.price,
        quantity: Math.min(50, Math.max(1, Math.floor(entry.quantity))),
        imageKey: product.imageKey,
      };
    })
    .filter((item): item is OrderLineItem & { imageKey: string } => item !== null);

  const subtotal = lineItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const totalCount = lineItems.reduce((sum, item) => sum + item.quantity, 0);
  const remainingForFreeDelivery = Math.max(0, storeSettings.freeDeliveryThreshold - subtotal);

  const whatsappDigits = storeSettings.whatsappNumber.replace(/\D/g, '');
  const whatsappTarget = whatsappDigits.startsWith('0')
    ? `92${whatsappDigits.slice(1)}`
    : whatsappDigits || STORE_WHATSAPP_INTL;

  const buildWhatsAppOrderUrl = (order?: OrderRecord | null) => {
    const itemsText = (order ? order.items : lineItems)
      .map((item) => `• ${item.name} x${item.quantity} (Rs. ${(item.price * item.quantity).toLocaleString('en-PK')})`)
      .join('\n');
    const summary = order
      ? `Hello Rose Gallery! I placed Order #${order.id.slice(0, 8).toUpperCase()}.\n\nItems:\n${itemsText}\n\nTotal: Rs. ${order.totalAmount.toLocaleString('en-PK')}\nName: ${order.customerName}\nPhone: ${order.customerPhone}\nAddress: ${order.customerAddress}, ${order.customerCity}`
      : `Hello Rose Gallery! I would like to order:\n${itemsText}\n\nTotal: Rs. ${subtotal.toLocaleString('en-PK')}`;
    return `https://wa.me/${whatsappTarget}?text=${encodeURIComponent(summary)}`;
  };

  const handlePlaceOrder = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (lineItems.length === 0) {
      setFormError('Your shopping bag is empty.');
      return;
    }

    const cleanName = customerName.trim().slice(0, VALIDATION_LIMITS.nameMax);
    const cleanPhone = customerPhone.trim();
    const cleanCity = customerCity.trim().slice(0, VALIDATION_LIMITS.cityMax);
    const cleanAddress = customerAddress.trim().slice(0, VALIDATION_LIMITS.addressMax);

    if (cleanName.length < 2) {
      setFormError('Please enter your full name.');
      return;
    }
    if (!VALIDATION_LIMITS.phonePattern.test(cleanPhone)) {
      setFormError('Please enter a valid phone number (digits, +, or -).');
      return;
    }
    if (cleanCity.length < 2) {
      setFormError('Please enter your city.');
      return;
    }
    if (cleanAddress.length < 5) {
      setFormError('Please enter your complete delivery address.');
      return;
    }

    setSubmitting(true);
    try {
      let activeUser = user;
      if (!activeUser) {
        activeUser = await onSignIn();
      }
      if (!activeUser) {
        setFormError('Please sign in with Google to save your order to our store database.');
        setSubmitting(false);
        return;
      }

      const orderId = `ord-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const sanitizedItems: OrderLineItem[] = lineItems.slice(0, VALIDATION_LIMITS.maxCartItems).map((item) => ({
        productId: item.productId,
        name: item.name,
        price: item.price,
        quantity: item.quantity,
      }));

      const orderPayload = {
        customerId: activeUser.uid,
        customerName: cleanName,
        customerEmail: (activeUser.email || 'customer@rosegallery.pk').slice(0, 120),
        customerPhone: cleanPhone,
        customerCity: cleanCity,
        customerAddress: cleanAddress,
        items: sanitizedItems,
        itemCount: totalCount,
        totalAmount: subtotal,
        paymentMethod,
        status: 'pending' as const,
        storeContactPhone: storeSettings.phoneNumber,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      const orderPath = `orders/${orderId}`;
      try {
        await setDoc(doc(db, 'orders', orderId), orderPayload);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, orderPath);
      }

      const createdRecord: OrderRecord = {
        id: orderId,
        customerId: activeUser.uid,
        customerName: cleanName,
        customerEmail: orderPayload.customerEmail,
        customerPhone: cleanPhone,
        customerCity: cleanCity,
        customerAddress: cleanAddress,
        items: sanitizedItems,
        itemCount: totalCount,
        totalAmount: subtotal,
        paymentMethod,
        status: 'pending',
        storeContactPhone: storeSettings.phoneNumber,
        createdAtMs: Date.now(),
      };

      setConfirmedOrder(createdRecord);
      onOrderCreated(createdRecord);
      onClearCart();
      setCustomerName('');
      setCustomerPhone('');
      setCustomerCity('');
      setCustomerAddress('');
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to submit order right now. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Shopping Bag and Checkout"
        className="w-full max-w-lg bg-[#fcfaf9] h-full flex flex-col border-l border-stone-200 shadow-2xl"
      >
        <div className="px-6 py-4 border-b border-stone-200 bg-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="w-5 h-5 text-[#8f4059]" />
            <h2 className="font-serif text-xl font-semibold text-stone-900">
              Your Shopping Bag ({totalCount})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setConfirmedOrder(null);
              onClose();
            }}
            aria-label="Close bag"
            className="p-2 text-stone-500 hover:text-stone-900 rounded-md transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {confirmedOrder ? (
            <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-5">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs uppercase tracking-wider text-emerald-700 font-semibold">
                    Order Saved to Database
                  </p>
                  <h3 className="font-serif text-xl font-semibold text-stone-900 mt-1">
                    Order #{confirmedOrder.id.slice(-6).toUpperCase()} Confirmed
                  </h3>
                  <p className="text-sm text-stone-600 mt-1">
                    Preparing shipment for {confirmedOrder.customerName}. Need help? Call or WhatsApp{' '}
                    <a
                      href={`tel:${storeSettings.phoneNumber}`}
                      className="font-semibold text-[#8f4059] underline"
                    >
                      {storeSettings.phoneNumber}
                    </a>
                    .
                  </p>
                </div>
              </div>

              <div className="border-t border-stone-200 pt-4 space-y-2 text-sm">
                {confirmedOrder.items.map((item) => (
                  <div key={item.productId} className="flex justify-between text-stone-700">
                    <span>
                      {item.name} × {item.quantity}
                    </span>
                    <span className="font-mono tabular-nums">
                      Rs. {(item.price * item.quantity).toLocaleString('en-PK')}
                    </span>
                  </div>
                ))}
                <div className="border-t border-stone-200 pt-2 flex justify-between font-semibold text-stone-900">
                  <span>Order Total ({confirmedOrder.paymentMethod})</span>
                  <span className="font-mono tabular-nums">
                    Rs. {confirmedOrder.totalAmount.toLocaleString('en-PK')}
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <a
                  href={buildWhatsAppOrderUrl(confirmedOrder)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Confirm on WhatsApp ({storeSettings.phoneNumber})</span>
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmedOrder(null);
                    onClose();
                  }}
                  className="px-4 py-2.5 text-sm font-medium text-stone-700 border border-stone-300 hover:bg-stone-100 rounded-md transition-colors cursor-pointer"
                >
                  Continue Shopping
                </button>
              </div>
            </div>
          ) : lineItems.length === 0 ? (
            <div className="py-16 text-center space-y-4">
              <ShoppingBag className="w-10 h-10 text-stone-300 mx-auto" />
              <p className="text-stone-600 text-sm">Your shopping bag is currently empty.</p>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 text-sm font-medium text-white bg-[#8f4059] hover:bg-[#763248] rounded-md transition-colors cursor-pointer"
              >
                Explore Collection
              </button>
            </div>
          ) : (
            <>
              <div className="bg-white border border-stone-200 rounded-lg px-4 py-3 text-xs text-stone-700">
                {remainingForFreeDelivery > 0 ? (
                  <span>
                    Add{' '}
                    <strong className="font-mono tabular-nums text-stone-900">
                      Rs. {remainingForFreeDelivery.toLocaleString('en-PK')}
                    </strong>{' '}
                    more for complimentary delivery across Pakistan.
                  </span>
                ) : (
                  <span className="text-emerald-800 font-medium">
                    Your order qualifies for complimentary delivery.
                  </span>
                )}
              </div>

              <div className="space-y-3">
                {lineItems.map((item) => (
                  <div
                    key={item.productId}
                    className="flex items-center gap-4 bg-white border border-stone-200 rounded-lg p-3"
                  >
                    <img
                      src={resolveProductImage(item.imageKey)}
                      alt={item.name}
                      referrerPolicy="no-referrer"
                      className="w-16 h-16 object-cover rounded-md bg-stone-100 shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <h4 className="text-sm font-semibold text-stone-900 truncate">{item.name}</h4>
                      <p className="text-xs font-mono tabular-nums text-stone-600 mt-0.5">
                        Rs. {item.price.toLocaleString('en-PK')} each
                      </p>
                      <div className="flex items-center gap-2 mt-2">
                        <button
                          type="button"
                          onClick={() => onUpdateQuantity(item.productId, -1)}
                          aria-label={`Decrease quantity of ${item.name}`}
                          className="w-7 h-7 flex items-center justify-center border border-stone-300 rounded text-stone-700 hover:bg-stone-100 cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-xs font-mono tabular-nums w-6 text-center">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => onUpdateQuantity(item.productId, 1)}
                          aria-label={`Increase quantity of ${item.name}`}
                          className="w-7 h-7 flex items-center justify-center border border-stone-300 rounded text-stone-700 hover:bg-stone-100 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="text-right space-y-2 shrink-0">
                      <p className="text-sm font-semibold font-mono tabular-nums text-stone-900">
                        Rs. {(item.price * item.quantity).toLocaleString('en-PK')}
                      </p>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(item.productId)}
                        aria-label={`Remove ${item.name}`}
                        className="text-stone-400 hover:text-rose-700 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4 ml-auto" />
                      </button>
                    </div>
                  </div>
                ))}

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={onClearCart}
                    className="text-xs text-stone-500 hover:text-stone-900 underline cursor-pointer"
                  >
                    Clear Bag
                  </button>
                  <div className="text-right">
                    <span className="text-xs text-stone-500 mr-2">Subtotal</span>
                    <span className="text-base font-semibold font-mono tabular-nums text-stone-900">
                      Rs. {subtotal.toLocaleString('en-PK')}
                    </span>
                  </div>
                </div>
              </div>

              <form
                onSubmit={handlePlaceOrder}
                className="bg-white border border-stone-200 rounded-xl p-5 space-y-4"
              >
                <div className="flex items-center justify-between border-b border-stone-200 pb-3">
                  <h3 className="font-serif text-lg font-semibold text-stone-900">
                    Checkout Details
                  </h3>
                  <span className="text-xs text-stone-500">
                    Helpline: {storeSettings.phoneNumber}
                  </span>
                </div>

                {formError && (
                  <p role="alert" className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-3 py-2">
                    {formError}
                  </p>
                )}

                <div className="space-y-3">
                  <div>
                    <label htmlFor="checkout-name" className="block text-xs font-medium text-stone-700 mb-1">
                      Full Name
                    </label>
                    <input
                      id="checkout-name"
                      type="text"
                      required
                      maxLength={VALIDATION_LIMITS.nameMax}
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="e.g. Ayesha Khan"
                      className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white focus:outline-none focus:border-[#8f4059]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="checkout-phone" className="block text-xs font-medium text-stone-700 mb-1">
                        Phone Number
                      </label>
                      <input
                        id="checkout-phone"
                        type="tel"
                        required
                        maxLength={25}
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="03XX-XXXXXXX"
                        className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white focus:outline-none focus:border-[#8f4059]"
                      />
                    </div>
                    <div>
                      <label htmlFor="checkout-city" className="block text-xs font-medium text-stone-700 mb-1">
                        City
                      </label>
                      <input
                        id="checkout-city"
                        type="text"
                        required
                        maxLength={VALIDATION_LIMITS.cityMax}
                        value={customerCity}
                        onChange={(e) => setCustomerCity(e.target.value)}
                        placeholder="Lahore / Karachi / Islamabad"
                        className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white focus:outline-none focus:border-[#8f4059]"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="checkout-address" className="block text-xs font-medium text-stone-700 mb-1">
                      Complete Delivery Address
                    </label>
                    <textarea
                      id="checkout-address"
                      required
                      rows={2}
                      maxLength={VALIDATION_LIMITS.addressMax}
                      value={customerAddress}
                      onChange={(e) => setCustomerAddress(e.target.value)}
                      placeholder="House, street, sector/block"
                      className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white focus:outline-none focus:border-[#8f4059]"
                    />
                  </div>

                  <div>
                    <span className="block text-xs font-medium text-stone-700 mb-1.5">
                      Order Confirmation Method
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {(['Cash on Delivery', 'WhatsApp Confirm'] as const).map((method) => (
                        <button
                          key={method}
                          type="button"
                          onClick={() => setPaymentMethod(method)}
                          className={`px-3 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                            paymentMethod === method
                              ? 'border-[#8f4059] bg-[#8f4059]/10 text-[#8f4059]'
                              : 'border-stone-200 bg-white text-stone-700 hover:border-stone-300'
                          }`}
                        >
                          {method}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="pt-2 space-y-2.5">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 px-4 text-sm font-medium text-white bg-[#8f4059] hover:bg-[#763248] disabled:opacity-60 rounded-md transition-colors cursor-pointer"
                  >
                    {submitting
                      ? 'Saving Order...'
                      : user
                      ? `Place Order — Rs. ${subtotal.toLocaleString('en-PK')}`
                      : `Sign in with Google & Place Order — Rs. ${subtotal.toLocaleString('en-PK')}`}
                  </button>

                  <a
                    href={buildWhatsAppOrderUrl(null)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-medium text-emerald-800 border border-emerald-300 hover:bg-emerald-50 rounded-md transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Quick Order via WhatsApp ({storeSettings.phoneNumber})</span>
                  </a>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
