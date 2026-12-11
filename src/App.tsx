/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  Check,
  Mail,
  MessageCircle,
  Phone,
  Search,
  ShoppingBag,
  Star,
  X,
} from 'lucide-react';
import { AccountModal } from './components/AccountModal';
import { CartDrawer } from './components/CartDrawer';
import {
  HERO_IMAGE,
  INITIAL_PRODUCTS,
  resolveProductImage,
  STARTER_REVIEWS,
} from './data/catalog';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase';
import {
  DEFAULT_STORE_SETTINGS,
  VALIDATION_LIMITS,
  type CartItem,
  type OrderRecord,
  type Product,
  type ProductCategory,
  type ReviewRecord,
  type StoreSettings,
} from './types/store';

const LOCAL_CART_KEY = 'roseGalleryCartV1';
const CATEGORIES: ('All' | ProductCategory)[] = [
  'All',
  'Scrunchies',
  'Sleepwear',
  'Hair Accessories',
];

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [storeSettings, setStoreSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);
  const [products, setProducts] = useState<Product[]>(INITIAL_PRODUCTS);
  const [reviews, setReviews] = useState<ReviewRecord[]>(STARTER_REVIEWS);

  const [selectedCategory, setSelectedCategory] = useState<'All' | ProductCategory>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_CART_KEY);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((item) => typeof item?.productId === 'string' && Number(item?.quantity) > 0)
        .slice(0, VALIDATION_LIMITS.maxCartItems);
    } catch {
      return [];
    }
  });

  const [justAddedId, setJustAddedId] = useState<string | null>(null);
  const [isBagOpen, setIsBagOpen] = useState(false);
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const [showAnnouncement, setShowAnnouncement] = useState(true);
  const [recentOrder, setRecentOrder] = useState<OrderRecord | null>(null);

  // Review form state
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewStatus, setReviewStatus] = useState('');

  // Contact inquiry form state
  const [inquiryName, setInquiryName] = useState('');
  const [inquiryPhone, setInquiryPhone] = useState('');
  const [inquiryMessage, setInquiryMessage] = useState('');
  const [inquiryStatus, setInquiryStatus] = useState('');

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const loadProducts = useCallback(async () => {
    try {
      const q = query(collection(db, 'products'), limit(50));
      const snap = await getDocs(q);
      if (!snap.empty) {
        const loaded: Product[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: String(data.name ?? ''),
            price: Number(data.price ?? 0),
            category: (data.category as ProductCategory) ?? 'Scrunchies',
            description: String(data.description ?? ''),
            imageKey: String(data.imageKey ?? 'scrunchie-satin'),
            inStock: Boolean(data.inStock ?? true),
          };
        });
        setProducts(loaded);
      }
    } catch {
      // Fallback to bundled catalog if rules/network restrict or empty
    }
  }, []);

  const loadStorefrontData = useCallback(async () => {
    try {
      const settingsSnap = await getDoc(doc(db, 'storeSettings', 'public'));
      if (settingsSnap.exists()) {
        const d = settingsSnap.data();
        setStoreSettings({
          storeName: String(d.storeName ?? DEFAULT_STORE_SETTINGS.storeName),
          phoneNumber: String(d.phoneNumber ?? DEFAULT_STORE_SETTINGS.phoneNumber),
          whatsappNumber: String(d.whatsappNumber ?? DEFAULT_STORE_SETTINGS.whatsappNumber),
          email: String(d.email ?? DEFAULT_STORE_SETTINGS.email),
          tagline: String(d.tagline ?? DEFAULT_STORE_SETTINGS.tagline),
          freeDeliveryThreshold: Number(
            d.freeDeliveryThreshold ?? DEFAULT_STORE_SETTINGS.freeDeliveryThreshold
          ),
        });
      }
    } catch {
      // Keep default settings with 03708758160
    }

    await loadProducts();

    try {
      const reviewsQuery = query(
        collection(db, 'reviews'),
        orderBy('createdAt', 'desc'),
        limit(12)
      );
      const revSnap = await getDocs(reviewsQuery);
      if (!revSnap.empty) {
        const dbReviews: ReviewRecord[] = revSnap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            authorId: String(data.authorId ?? ''),
            authorName: String(data.authorName ?? 'Verified Customer'),
            rating: Number(data.rating ?? 5),
            comment: String(data.comment ?? ''),
            createdAtMs:
              data.createdAt && typeof data.createdAt.toMillis === 'function'
                ? data.createdAt.toMillis()
                : Date.now(),
          };
        });
        setReviews([...dbReviews, ...STARTER_REVIEWS].slice(0, 6));
      }
    } catch {
      // Keep starter reviews
    }
  }, [loadProducts]);

  useEffect(() => {
    void loadStorefrontData();
  }, [loadStorefrontData]);

  // Load user's saved cart from Firestore when signed in
  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;

    async function syncUserCart() {
      const cartPath = `carts/${user!.uid}`;
      try {
        const cartSnap = await getDoc(doc(db, 'carts', user!.uid));
        if (!cancelled && cartSnap.exists()) {
          const data = cartSnap.data();
          if (Array.isArray(data.items) && data.items.length > 0) {
            setCart(
              data.items
                .filter((i) => typeof i?.productId === 'string' && Number(i?.quantity) > 0)
                .slice(0, VALIDATION_LIMITS.maxCartItems)
            );
          }
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, cartPath);
      }
    }

    void syncUserCart();
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  const persistCart = useCallback(
    async (nextCart: CartItem[]) => {
      try {
        localStorage.setItem(LOCAL_CART_KEY, JSON.stringify(nextCart));
      } catch {
        // Ignore storage quota issues
      }

      if (user && user.emailVerified) {
        const sanitized = nextCart.slice(0, VALIDATION_LIMITS.maxCartItems).map((item) => ({
          productId: item.productId.slice(0, 64),
          quantity: Math.min(50, Math.max(1, Math.floor(item.quantity))),
        }));
        try {
          await setDoc(doc(db, 'carts', user.uid), {
            userId: user.uid,
            items: sanitized,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `carts/${user.uid}`);
        }
      }
    },
    [user]
  );

  const handleSignIn = async (): Promise<User | null> => {
    try {
      const result = await signInWithPopup(auth, googleProvider);
      return result.user;
    } catch {
      return null;
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const handleAddToCart = (productId: string) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.productId === productId);
      const next = existing
        ? prev.map((i) =>
            i.productId === productId ? { ...i, quantity: Math.min(50, i.quantity + 1) } : i
          )
        : prev.length < VALIDATION_LIMITS.maxCartItems
        ? [...prev, { productId, quantity: 1 }]
        : prev;
      void persistCart(next);
      return next;
    });
    setJustAddedId(productId);
    window.setTimeout(() => {
      setJustAddedId((curr) => (curr === productId ? null : curr));
    }, 1200);
  };

  const handleUpdateQuantity = (productId: string, delta: number) => {
    setCart((prev) => {
      const next = prev
        .map((i) => (i.productId === productId ? { ...i, quantity: i.quantity + delta } : i))
        .filter((i) => i.quantity > 0);
      void persistCart(next);
      return next;
    });
  };

  const handleRemoveItem = (productId: string) => {
    setCart((prev) => {
      const next = prev.filter((i) => i.productId !== productId);
      void persistCart(next);
      return next;
    });
  };

  const handleClearCart = () => {
    setCart([]);
    void persistCart([]);
  };

  const handleSubmitReview = async (e: FormEvent) => {
    e.preventDefault();
    setReviewStatus('');
    const cleanComment = reviewComment.trim().slice(0, VALIDATION_LIMITS.commentMax);
    if (cleanComment.length < 3) {
      setReviewStatus('Please write at least a short sentence for your review.');
      return;
    }

    let activeUser = user;
    if (!activeUser) {
      activeUser = await handleSignIn();
    }
    if (!activeUser) {
      setReviewStatus('Sign in with Google to publish your review.');
      return;
    }

    const reviewId = `rev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const authorName = (activeUser.displayName || 'Rose Gallery Customer').slice(0, 80);

    try {
      await setDoc(doc(db, 'reviews', reviewId), {
        authorId: activeUser.uid,
        authorName,
        rating: reviewRating,
        comment: cleanComment,
        createdAt: serverTimestamp(),
      });
      setReviews((prev) => [
        {
          id: reviewId,
          authorId: activeUser!.uid,
          authorName,
          rating: reviewRating,
          comment: cleanComment,
          createdAtMs: Date.now(),
        },
        ...prev,
      ]);
      setReviewComment('');
      setReviewStatus('Thank you! Your review is now saved.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `reviews/${reviewId}`);
    }
  };

  const handleSubmitInquiry = async (e: FormEvent) => {
    e.preventDefault();
    setInquiryStatus('');

    const cleanName = inquiryName.trim().slice(0, 80);
    const cleanPhone = inquiryPhone.trim();
    const cleanMessage = inquiryMessage.trim().slice(0, VALIDATION_LIMITS.messageMax);

    if (cleanName.length < 2) {
      setInquiryStatus('Please enter your name.');
      return;
    }
    if (!VALIDATION_LIMITS.phonePattern.test(cleanPhone)) {
      setInquiryStatus('Please enter a valid phone number.');
      return;
    }
    if (cleanMessage.length < 3) {
      setInquiryStatus('Please enter your message.');
      return;
    }

    let activeUser = user;
    if (!activeUser) {
      activeUser = await handleSignIn();
    }
    if (!activeUser) {
      setInquiryStatus(
        `Please sign in with Google to send a message, or call ${storeSettings.phoneNumber} directly.`
      );
      return;
    }

    const inquiryId = `inq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    try {
      await setDoc(doc(db, 'inquiries', inquiryId), {
        customerId: activeUser.uid,
        name: cleanName,
        phone: cleanPhone,
        message: cleanMessage,
        status: 'new',
        createdAt: serverTimestamp(),
      });
      setInquiryName('');
      setInquiryPhone('');
      setInquiryMessage('');
      setInquiryStatus(`Message saved! We will reach out from ${storeSettings.phoneNumber} soon.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `inquiries/${inquiryId}`);
    }
  };

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((product) => {
      const matchesCategory = selectedCategory === 'All' || product.category === selectedCategory;
      const matchesSearch =
        !q ||
        product.name.toLowerCase().includes(q) ||
        product.category.toLowerCase().includes(q) ||
        product.description.toLowerCase().includes(q);
      return matchesCategory && matchesSearch;
    });
  }, [products, selectedCategory, searchQuery]);

  const totalBagCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  const whatsappDigits = storeSettings.whatsappNumber.replace(/\D/g, '');
  const whatsappIntl = whatsappDigits.startsWith('0')
    ? `92${whatsappDigits.slice(1)}`
    : whatsappDigits;

  const chooseCategoryAndScroll = (category: ProductCategory) => {
    setSelectedCategory(category);
    document.getElementById('shop')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#fcfaf9] text-stone-900">
      {showAnnouncement && (
        <div className="h-9 bg-[#8f4059] text-white px-4 flex items-center justify-center relative text-xs">
          <p className="truncate pr-8">
            {storeSettings.tagline} · Order or WhatsApp:{' '}
            <a
              href={`tel:${storeSettings.phoneNumber}`}
              className="underline font-medium hover:text-rose-100"
            >
              {storeSettings.phoneNumber}
            </a>
          </p>
          <button
            type="button"
            onClick={() => setShowAnnouncement(false)}
            aria-label="Dismiss announcement"
            className="absolute right-3 p-1 text-rose-100 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-stone-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="#home"
            className="font-serif text-xl sm:text-2xl font-semibold tracking-tight text-stone-900 whitespace-nowrap shrink-0"
          >
            {storeSettings.storeName}
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-stone-600"
          >
            <a
              href="#categories"
              className="hover:text-stone-900 transition-colors whitespace-nowrap shrink-0"
            >
              Categories
            </a>
            <a
              href="#shop"
              className="hover:text-stone-900 transition-colors whitespace-nowrap shrink-0"
            >
              Shop
            </a>
            <a
              href="#about"
              className="hover:text-stone-900 transition-colors whitespace-nowrap shrink-0"
            >
              Our Story
            </a>
            <a
              href="#contact"
              className="hover:text-stone-900 transition-colors whitespace-nowrap shrink-0"
            >
              Contact
            </a>
            <button
              type="button"
              onClick={() => setIsAccountOpen(true)}
              className="hover:text-stone-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {user ? 'My Orders' : 'Sign In'}
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setIsBagOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-[#8f4059] hover:bg-[#763248] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4" aria-hidden="true" />
              <span className="font-mono tabular-nums">Bag ({totalBagCount})</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* HERO SECTION */}
        <section id="home" className="border-b border-stone-200 bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-8 py-12 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-5 flex flex-col justify-center space-y-6">
              <p className="text-xs uppercase tracking-[0.16em] text-[#8f4059] font-semibold">
                Curated Everyday Comfort
              </p>
              <h1 className="font-serif text-4xl sm:text-5xl font-semibold tracking-tight text-stone-900 leading-[1.12] [text-wrap:balance]">
                Silk scrunchies, soft sleepwear, and timeless hair pieces.
              </h1>
              <p className="text-base text-stone-600 leading-relaxed max-w-md">
                {storeSettings.tagline} Thoughtfully crafted pieces for restful nights and effortless everyday styling, delivered straight to your doorstep.
              </p>
              <div className="flex flex-wrap items-center gap-4 pt-2">
                <a
                  href="#shop"
                  className="px-6 py-3 text-sm font-medium text-white bg-[#8f4059] hover:bg-[#763248] rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  Shop Collection
                </a>
                <a
                  href={`tel:${storeSettings.phoneNumber}`}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-stone-800 border border-stone-300 hover:border-stone-400 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Phone className="w-4 h-4 text-[#8f4059]" aria-hidden="true" />
                  <span className="font-mono tabular-nums">{storeSettings.phoneNumber}</span>
                </a>
              </div>
              <div className="pt-4 border-t border-stone-200 flex items-center gap-6 text-xs text-stone-500">
                <span>Cash on Delivery</span>
                <span aria-hidden="true">·</span>
                <span>Free delivery above Rs. {storeSettings.freeDeliveryThreshold.toLocaleString('en-PK')}</span>
                <span aria-hidden="true">·</span>
                <span>15 Boutique Pieces</span>
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="h-full min-h-[280px] sm:min-h-[380px] rounded-xl overflow-hidden bg-stone-100 border border-stone-200">
                <img
                  src={HERO_IMAGE}
                  alt="Rose Gallery silk scrunchies, dusty-rose satin sleepwear, and floral pearl hair clips"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>
        </section>

        {/* CATEGORIES SECTION */}
        <section id="categories" className="max-w-7xl mx-auto px-4 sm:px-8 py-14 border-b border-stone-200">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-stone-900">
                Shop By Category
              </h2>
              <p className="text-sm text-stone-600 mt-1">
                Explore our three signature collections.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsAccountOpen(true)}
              className="md:hidden self-start text-xs font-medium text-[#8f4059] underline cursor-pointer"
            >
              {user ? 'View My Orders' : 'Sign In / Track Orders'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              {
                category: 'Scrunchies' as ProductCategory,
                subtitle: 'Satin & Vintage Floral',
                description: 'Gentle silk-sheen and botanical cotton scrunchies built for everyday hold.',
                imageKey: 'scrunchie-satin',
              },
              {
                category: 'Sleepwear' as ProductCategory,
                subtitle: 'Satin & Cotton Sets',
                description: 'Breathable night suits and soft loungewear tailored for restful sleep.',
                imageKey: 'sleepwear-satin',
              },
              {
                category: 'Hair Accessories' as ProductCategory,
                subtitle: 'Clips, Bows & Ties',
                description: 'Pearl barrettes, satin bows, and rose-tinted claw clips to complete your look.',
                imageKey: 'accessories-pearl',
              },
            ].map((item) => (
              <button
                key={item.category}
                type="button"
                onClick={() => chooseCategoryAndScroll(item.category)}
                className="group text-left bg-white border border-stone-200 rounded-xl overflow-hidden transition-transform duration-200 hover:-translate-y-0.5 cursor-pointer"
              >
                <div className="aspect-[4/3] w-full bg-stone-100 overflow-hidden">
                  <img
                    src={resolveProductImage(item.imageKey)}
                    alt={item.category}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                </div>
                <div className="p-5 space-y-1.5">
                  <p className="text-xs uppercase tracking-wider text-stone-500">{item.subtitle}</p>
                  <h3 className="font-serif text-xl font-semibold text-stone-900">
                    {item.category}
                  </h3>
                  <p className="text-sm text-stone-600">{item.description}</p>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* PRODUCT CATALOG SECTION */}
        <section id="shop" className="max-w-7xl mx-auto px-4 sm:px-8 py-14 border-b border-stone-200">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 mb-8">
            <div>
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-stone-900">
                Our Collection
              </h2>
              <p className="text-sm text-stone-600 mt-1">
                Showing {filteredProducts.length} of {products.length} pieces
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="flex items-center gap-1 p-1 bg-stone-100 border border-stone-200 rounded-lg overflow-x-auto">
                {CATEGORIES.map((category) => (
                  <button
                    key={category}
                    type="button"
                    onClick={() => setSelectedCategory(category)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      selectedCategory === category
                        ? 'bg-white text-stone-900 shadow-xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {category === 'All' ? 'All Products' : category}
                  </button>
                ))}
              </div>

              <div className="relative min-w-[220px]">
                <Search
                  className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search scrunchies, sleepwear..."
                  aria-label="Search products"
                  className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:outline-none focus:border-[#8f4059]"
                />
              </div>
            </div>
          </div>

          {filteredProducts.length === 0 ? (
            <div className="bg-white border border-stone-200 rounded-xl p-12 text-center space-y-3">
              <p className="text-stone-600 text-sm">No products match your search.</p>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('All');
                  setSearchQuery('');
                }}
                className="px-4 py-2 text-xs font-medium text-[#8f4059] border border-[#8f4059] rounded-md hover:bg-[#8f4059]/5 cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-8">
              {filteredProducts.map((product) => {
                const isAdded = justAddedId === product.id;
                return (
                  <article
                    key={product.id}
                    className="bg-white border border-stone-200 rounded-xl overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5"
                  >
                    <div className="aspect-[4/3] w-full bg-stone-100 overflow-hidden">
                      <img
                        src={resolveProductImage(product.imageKey)}
                        alt={product.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs uppercase tracking-wider text-stone-500">
                          <span>{product.category}</span>
                          <span>{product.inStock ? 'In Stock' : 'Sold Out'}</span>
                        </div>
                        <h3 className="text-base font-semibold text-stone-900">{product.name}</h3>
                        <p className="text-sm text-stone-600 line-clamp-2">{product.description}</p>
                      </div>

                      <div className="pt-3 border-t border-stone-100 flex items-center justify-between gap-3">
                        <span className="text-base font-semibold font-mono tabular-nums text-stone-900">
                          Rs. {product.price.toLocaleString('en-PK')}
                        </span>
                        <button
                          type="button"
                          disabled={!product.inStock}
                          onClick={() => handleAddToCart(product.id)}
                          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            isAdded
                              ? 'bg-emerald-700 text-white'
                              : 'bg-[#8f4059] hover:bg-[#763248] text-white disabled:opacity-50'
                          }`}
                        >
                          {isAdded ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Added</span>
                            </>
                          ) : (
                            <span>Add to Bag</span>
                          )}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* STORY & REVIEWS SECTION */}
        <section id="about" className="max-w-7xl mx-auto px-4 sm:px-8 py-14 border-b border-stone-200">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
            <div className="lg:col-span-5 space-y-5">
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-stone-900">
                Our Story
              </h2>
              <p className="text-sm sm:text-base text-stone-600 leading-relaxed">
                Rose Gallery was created for those who appreciate simple elegance, gentle fabrics, and thoughtful everyday details.
              </p>
              <p className="text-sm sm:text-base text-stone-600 leading-relaxed">
                From satin scrunchies that protect your hair to breathable night suits designed for deep comfort, every piece is selected to make your daily routine feel special without overpaying.
              </p>
              <div className="pt-4 border-t border-stone-200 grid grid-cols-3 gap-4 text-xs">
                <div>
                  <p className="font-semibold text-stone-900">Soft Fabrics</p>
                  <p className="text-stone-500 mt-1">Gentle satin & cotton</p>
                </div>
                <div>
                  <p className="font-semibold text-stone-900">Fair Pricing</p>
                  <p className="text-stone-500 mt-1">Starting at Rs. 400</p>
                </div>
                <div>
                  <p className="font-semibold text-stone-900">Direct Care</p>
                  <p className="text-stone-500 mt-1 font-mono tabular-nums">{storeSettings.phoneNumber}</p>
                </div>
              </div>
            </div>

            <div id="reviews" className="lg:col-span-7 space-y-6">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-2xl font-semibold text-stone-900">
                  Customer Reviews
                </h2>
                <span className="text-xs text-stone-500">5.0 average rating</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {reviews.slice(0, 4).map((review) => (
                  <div
                    key={review.id}
                    className="bg-white border border-stone-200 rounded-xl p-5 space-y-2.5"
                  >
                    <div className="flex items-center gap-0.5 text-amber-500" aria-label={`${review.rating} out of 5 stars`}>
                      {Array.from({ length: review.rating }).map((_, idx) => (
                        <Star key={idx} className="w-3.5 h-3.5 fill-current" />
                      ))}
                    </div>
                    <p className="text-sm text-stone-700 leading-relaxed">"{review.comment}"</p>
                    <p className="text-xs font-medium text-stone-500">{review.authorName}</p>
                  </div>
                ))}
              </div>

              <form
                onSubmit={handleSubmitReview}
                className="bg-white border border-stone-200 rounded-xl p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-stone-900">Leave a Customer Review</h3>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setReviewRating(star)}
                        aria-label={`Rate ${star} stars`}
                        className="p-0.5 cursor-pointer"
                      >
                        <Star
                          className={`w-4 h-4 ${
                            star <= reviewRating
                              ? 'text-amber-500 fill-amber-500'
                              : 'text-stone-300'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    maxLength={VALIDATION_LIMITS.commentMax}
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                    placeholder="Share your experience with Rose Gallery..."
                    className="flex-1 px-3 py-2 text-sm border border-stone-300 rounded-md focus:outline-none focus:border-[#8f4059]"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-medium text-white bg-[#8f4059] hover:bg-[#763248] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {user ? 'Post Review' : 'Sign In & Post'}
                  </button>
                </div>
                {reviewStatus && <p className="text-xs text-stone-600">{reviewStatus}</p>}
              </form>
            </div>
          </div>
        </section>

        {/* CONTACT SECTION */}
        <section id="contact" className="max-w-7xl mx-auto px-4 sm:px-8 py-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
            <div className="lg:col-span-5 space-y-5">
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-stone-900">
                Contact Us
              </h2>
              <p className="text-sm sm:text-base text-stone-600">
                Questions about sizing, bulk gift sets, or order tracking? Call or message us anytime.
              </p>

              <div className="space-y-3 pt-2">
                <a
                  href={`tel:${storeSettings.phoneNumber}`}
                  className="flex items-center gap-3 p-4 bg-white border border-stone-200 rounded-xl hover:border-[#8f4059] transition-colors"
                >
                  <Phone className="w-5 h-5 text-[#8f4059] shrink-0" />
                  <div>
                    <p className="text-xs text-stone-500">Phone & Order Helpline</p>
                    <p className="text-base font-semibold font-mono tabular-nums text-stone-900">
                      {storeSettings.phoneNumber}
                    </p>
                  </div>
                </a>

                <a
                  href={`https://wa.me/${whatsappIntl}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-3 p-4 bg-white border border-stone-200 rounded-xl hover:border-emerald-600 transition-colors"
                >
                  <MessageCircle className="w-5 h-5 text-emerald-700 shrink-0" />
                  <div>
                    <p className="text-xs text-stone-500">WhatsApp Chat</p>
                    <p className="text-base font-semibold font-mono tabular-nums text-stone-900">
                      {storeSettings.whatsappNumber}
                    </p>
                  </div>
                </a>

                <a
                  href={`mailto:${storeSettings.email}`}
                  className="flex items-center gap-3 p-4 bg-white border border-stone-200 rounded-xl hover:border-stone-400 transition-colors"
                >
                  <Mail className="w-5 h-5 text-stone-600 shrink-0" />
                  <div>
                    <p className="text-xs text-stone-500">Email</p>
                    <p className="text-sm font-medium text-stone-900">{storeSettings.email}</p>
                  </div>
                </a>
              </div>
            </div>

            <div className="lg:col-span-7">
              <form
                onSubmit={handleSubmitInquiry}
                className="bg-white border border-stone-200 rounded-xl p-6 sm:p-8 space-y-4"
              >
                <h3 className="font-serif text-xl font-semibold text-stone-900">
                  Send a Message
                </h3>
                <p className="text-xs text-stone-500">
                  Messages are stored securely in Firebase so our team can respond promptly.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="inq-name" className="block text-xs font-medium text-stone-700 mb-1">
                      Your Name
                    </label>
                    <input
                      id="inq-name"
                      type="text"
                      required
                      maxLength={80}
                      value={inquiryName}
                      onChange={(e) => setInquiryName(e.target.value)}
                      placeholder="Full name"
                      className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md focus:outline-none focus:border-[#8f4059]"
                    />
                  </div>
                  <div>
                    <label htmlFor="inq-phone" className="block text-xs font-medium text-stone-700 mb-1">
                      Your Phone Number
                    </label>
                    <input
                      id="inq-phone"
                      type="tel"
                      required
                      maxLength={25}
                      value={inquiryPhone}
                      onChange={(e) => setInquiryPhone(e.target.value)}
                      placeholder="03XX-XXXXXXX"
                      className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md focus:outline-none focus:border-[#8f4059]"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="inq-msg" className="block text-xs font-medium text-stone-700 mb-1">
                    Message
                  </label>
                  <textarea
                    id="inq-msg"
                    rows={3}
                    required
                    maxLength={VALIDATION_LIMITS.messageMax}
                    value={inquiryMessage}
                    onChange={(e) => setInquiryMessage(e.target.value)}
                    placeholder="Ask about a product, size, or custom order..."
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md focus:outline-none focus:border-[#8f4059]"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="submit"
                    className="px-5 py-2.5 text-sm font-medium text-white bg-[#8f4059] hover:bg-[#763248] rounded-md transition-colors cursor-pointer"
                  >
                    {user ? 'Send Message' : 'Sign in with Google & Send'}
                  </button>
                  {inquiryStatus && <p className="text-xs text-stone-700">{inquiryStatus}</p>}
                </div>
              </form>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-stone-200 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-stone-500">
          <div className="flex items-center gap-3">
            <span className="font-serif text-base font-semibold text-stone-900">
              {storeSettings.storeName}
            </span>
            <span aria-hidden="true">·</span>
            <a
              href={`tel:${storeSettings.phoneNumber}`}
              className="font-mono tabular-nums text-stone-700 hover:text-[#8f4059]"
            >
              {storeSettings.phoneNumber}
            </a>
          </div>
          <div className="flex items-center gap-5">
            <a href="#categories" className="hover:text-stone-900">
              Categories
            </a>
            <a href="#shop" className="hover:text-stone-900">
              Shop
            </a>
            <a href="#contact" className="hover:text-stone-900">
              Contact
            </a>
            <span>© 2026 Rose Gallery</span>
          </div>
        </div>
      </footer>

      <CartDrawer
        isOpen={isBagOpen}
        onClose={() => setIsBagOpen(false)}
        cart={cart}
        products={products}
        storeSettings={storeSettings}
        user={user}
        onSignIn={handleSignIn}
        onUpdateQuantity={handleUpdateQuantity}
        onRemoveItem={handleRemoveItem}
        onClearCart={handleClearCart}
        onOrderCreated={(order) => setRecentOrder(order)}
      />

      <AccountModal
        isOpen={isAccountOpen}
        onClose={() => setIsAccountOpen(false)}
        user={user}
        authReady={authReady}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        storeSettings={storeSettings}
        onStoreSettingsUpdated={(next) => setStoreSettings(next)}
        products={products}
        onRefreshProducts={loadProducts}
        recentLocalOrder={recentOrder}
      />
    </div>
  );
}
